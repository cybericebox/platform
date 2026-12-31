"use client"
import { SelectMenu } from "@ui/controls/select-menu"
import { useT } from "@/i18n/useT"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { TriangleAlert } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { ApiError } from "@/api/client"
import { getPolicyRetention, type PolicyPeriod, type PolicyRetention } from "@/api/privacyPolicy"
import { cfg } from "@/lib/settings"
import { getLimitSettings, resetLimitSettings, saveLimitSettings, type LimitCard, type LimitField, type LimitKind, type LimitSettings } from "@/api/platformLimits"
import { localizedError } from "@/i18n/apiError"
import { tPlural } from "@/i18n/plural"
import { t } from "@/i18n/t"
import { bestUnit, fromBase, toBase, unitsOfKind, type Unit } from "@/lib/limitUnits"
import { useRole } from "@/lib/useRole"
import { cn } from "@/utils/cn"
import { Button } from "@/components/ui/button"
import { FormCard, FormRow } from "@ui/page/FormPage"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FieldValidation } from "@/components/ui/field-validation"
import { LoadError } from "@/components/ui/load-error"
import { NumberField, parseNumberInput } from "@ui/controls/number-field"
import { CardActions } from "@/components/settings/CardActions"
import { useCardPending } from "@/components/settings/cardPending"
import { LoadingArea, Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"

export type LimitGroup = { titleKey?: string; keys: string[] }

type Entry = { text: string; unit?: Unit }
type Draft = Record<string, Entry>

// Cross-field rules, checked when both keys are on the card (the server checks them too).
const RULES: { key: string; other: string; holds: (value: number, other: number) => boolean; message: string }[] = [
  { key: "InactivityGrace", other: "InactiveAccount", holds: (value, other) => value < other, message: "admin.limits.error.lessThan" },
  { key: "LabTelemetryParticipants", other: "LabTelemetry", holds: (value, other) => value <= other, message: "admin.limits.error.atMost" },
  { key: "LeaseMax", other: "Lease", holds: (value, other) => value >= other, message: "admin.limits.error.atLeast" },
  { key: "EntryBytes", other: "UnpackedBytes", holds: (value, other) => value <= other, message: "admin.limits.error.atMost" },
]

/** Room for the loaded form (two columns of ~6.5rem rows, group headings, buttons), so loader → data does not shift. */
export function reservedHeight(groups: LimitGroup[], withButtons: boolean): string {
  const rem = groups.reduce((sum, group) => sum + (group.titleKey ? 1.75 : 0) + Math.ceil(group.keys.length / 2) * 6.5, 0)
    + Math.max(0, groups.length - 1) * 1.5 + (withButtons ? 4.5 : 0)
  return `${rem}rem`
}

/** "36 h", "3 days", "512 MiB", "1000": the value in the largest allowed unit that divides it; `genitive` reads after "is before" ("3 years"). */
function formatAmount(kind: LimitKind, value: number, allowed: Unit[], genitive = false): string {
  const unit = bestUnit(kind, value, allowed)
  const count = fromBase(value, unit)
  return unit ? t("admin.limits.amount", { count, unit: tPlural(`admin.limits.${genitive ? "unitGen" : "unit"}.${unit}`, count) }) : String(count)
}

function draftOf(settings: LimitSettings, units: Record<string, Unit[]>): Draft {
  return Object.fromEntries(settings.Fields.map((field) => {
    const unit = bestUnit(field.Kind, field.Value, units[field.Key] ?? [])
    return [field.Key, { text: String(fromBase(field.Value, unit)), unit }]
  }))
}

/** The entry in base units (seconds, bytes); null when empty, NaN when not a positive whole base value. */
function baseOf(entry: Entry | undefined): number | null {
  const amount = parseNumberInput(entry?.text ?? "")
  if (amount === null || Number.isNaN(amount)) return amount
  const base = toBase(amount, entry?.unit)
  return Number.isSafeInteger(base) ? base : Number.NaN
}

function rangeMessage(field: LimitField, min: number, max: number, allowed: Unit[]): string {
  if (allowed.length) allowed = [...new Set([...allowed, ...unitsOfKind(field.Kind)])]
  return t("admin.limits.error.range", { min: formatAmount(field.Kind, min, allowed), max: formatAmount(field.Kind, max, allowed) })
}

/** The field a validation error names (Status.Context.field), with the range when the server sends one. */
function serverField(err: unknown): { field: string; min?: number; max?: number } | null {
  if (!(err instanceof ApiError)) return null
  const context = (err.body as { Status?: { Context?: { field?: unknown; min?: unknown; max?: unknown } } } | null)?.Status?.Context
  if (!context || typeof context.field !== "string") return null
  return {
    field: context.field,
    min: typeof context.min === "number" ? context.min : undefined,
    max: typeof context.max === "number" ? context.max : undefined,
  }
}

/**
 * A card of typed integer limits (durations, sizes, counts) for one settings object. Loads itself; each
 * field is a number with a unit, the privacy-policy note shown only when the value differs from the Policy. The
 * save sends every field in base units, busies only its own button and keeps edits typed meanwhile.
 */
/** The first cards up to half of all the rows stand on the left, the rest on the right. */
function twoColumns(groups: LimitGroup[]): [LimitGroup[], LimitGroup[]] {
  const half = Math.ceil(groups.reduce((sum, group) => sum + group.keys.length, 0) / 2)
  let rows = 0
  const cut = groups.findIndex((group) => (rows += group.keys.length) > half)
  return cut < 0 ? [groups, []] : [groups.slice(0, cut), groups.slice(cut)]
}

export function LimitSettingsCard({ card, title, description, groups, units, labelKey, frames = false }: {
  card: LimitCard
  title: string
  description?: string
  groups: LimitGroup[]
  units: Record<string, Unit[]>
  labelKey: (key: string) => string
  /** Each group in a frame of its own, one row per value: the name at the left, the number and the unit on one edge. */
  frames?: boolean
}) {
  const t = useT()
  const canWrite = useRole().can("platform.settings.write")
  const idPrefix = useId()
  const [settings, setSettings] = useCachedState<LimitSettings | null>(`limits:${card}`, null)
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  // The Privacy Policy's periods (retention card only): they cap the values and fill the note under the fields.
  // A failed load only costs the note and the check, never the saving. "off": the installation has no retention file (NEXT_PUBLIC_RETENTION_URL empty),
  // so nothing is fetched, compared or shown for it.
  const [policy, setPolicy] = useState<{ status: "loading" } | { status: "off" } | { status: "error"; cause: unknown } | { status: "ready"; periods: PolicyRetention }>({ status: "loading" })
  const [draft, setDraft] = useState<Draft>(() => (settings ? draftOf(settings, units) : {}))
  const [checked, setChecked] = useState(false)
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const [saveBusy, setSaveBusy] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetError, setResetError] = useState("")
  const edits = useRef(0)
  // The newest save/reset: an older answer arriving later is dropped.
  const requestSeq = useRef(0)
  // The units are fixed for the life of the card: one source for the load, the save and the render.
  const [fixedUnits] = useState(units)
  const draftRef = useRef(draft)
  useEffect(() => { draftRef.current = draft }, [draft])

  const load = useCallback(async () => {
    setLoadError(null)
    if (!hasCached(`limits:${card}`)) setSettings(null)
    try {
      const next = await getLimitSettings(card)
      setSettings(next)
      // The kept values may already be in the form: a quiet refresh never overwrites what was typed since.
      if (edits.current === 0) setDraft(draftOf(next, fixedUnits))
    } catch (cause) {
      setLoadError({ cause })
    }
  }, [card, fixedUnits, setSettings])

  useEffect(() => { queueMicrotask(() => void load()) }, [load])

  const loadPolicy = useCallback(async () => {
    const url = cfg("retention-url")
    if (!url) {
      setPolicy({ status: "off" })
      return
    }
    setPolicy({ status: "loading" })
    try {
      setPolicy({ status: "ready", periods: await getPolicyRetention(url) })
    } catch (cause) {
      setPolicy({ status: "error", cause })
    }
  }, [])

  useEffect(() => { if (card === "retention") queueMicrotask(() => void loadPolicy()) }, [card, loadPolicy])
  useCardPending((!settings && !loadError) || (card === "retention" && policy.status === "loading"))

  /** The Policy's period for a published field in seconds; none while the Policy is not loaded or does not name the field. */
  const policyOf = (field: LimitField): PolicyPeriod | undefined => (field.InPrivacyPolicy && policy.status === "ready" ? policy.periods[field.Key] : undefined)

  const fields = settings?.Fields ?? []
  const byKey = new Map(fields.map((field) => [field.Key, field]))
  // Only grouped fields render, so only they are validated and can show a server error.
  const rendered = new Set(groups.flatMap((group) => group.keys))
  const shown = fields.filter((field) => rendered.has(field.Key))
  const allowed = (key: string) => fixedUnits[key] ?? []

  function validate(): Record<string, string> {
    const errors: Record<string, string> = {}
    for (const field of shown) {
      const base = baseOf(draft[field.Key])
      if (base === null) errors[field.Key] = t("admin.limits.error.required")
      else if (Number.isNaN(base) || base < field.Min || base > field.Max) errors[field.Key] = rangeMessage(field, field.Min, field.Max, allowed(field.Key))
    }
    for (const rule of RULES) {
      if (!rendered.has(rule.key) || !rendered.has(rule.other) || !byKey.has(rule.key) || !byKey.has(rule.other) || errors[rule.key] || errors[rule.other]) continue
      const value = baseOf(draft[rule.key]) as number
      const other = baseOf(draft[rule.other]) as number
      if (!rule.holds(value, other)) errors[rule.key] = t(rule.message, { field: t(labelKey(rule.other)) })
    }
    return errors
  }

  const clientErrors = checked ? validate() : {}
  const dirty = fields.some((field) => baseOf(draft[field.Key]) !== field.Value)

  function edit(key: string, change: Partial<Entry>) {
    edits.current += 1
    setDraft((current) => ({ ...current, [key]: { ...current[key], ...change } }))
    setServerErrors((current) => {
      if (!(key in current)) return current
      const rest = { ...current }
      delete rest[key]
      return rest
    })
  }

  async function save() {
    if (saveBusy || !dirty || !settings) return
    setChecked(true)
    if (Object.keys(validate()).length > 0) return
    setSaveBusy(true)
    setServerErrors({})
    const seen = edits.current
    const seq = ++requestSeq.current
    const submitted = draftRef.current
    const values = Object.fromEntries(fields.map((field) => [field.Key, baseOf(draft[field.Key]) as number]))
    try {
      const next = await saveLimitSettings(card, values)
      if (seq !== requestSeq.current) return
      setSettings(next)
      // Edits typed while the save was running stay in the form.
      if (edits.current === seen) { setDraft(draftOf(next, fixedUnits)); setChecked(false) }
      toast.success(t("admin.limits.savedNamed", { name: title }))
    } catch (err) {
      if (seq !== requestSeq.current) return
      const named = serverField(err)
      const field = named && rendered.has(named.field) ? byKey.get(named.field) : undefined
      if (named && field) {
        // The field was edited during the save: the error is about the old value.
        if (draftRef.current[field.Key] === submitted[field.Key]) {
          const message = named.min !== undefined && named.max !== undefined ? rangeMessage(field, named.min, named.max, allowed(field.Key)) : localizedError(err)
          setServerErrors({ [field.Key]: message })
        } else {
          toast.error(localizedError(err))
        }
      } else {
        toast.error(localizedError(err))
      }
    } finally {
      setSaveBusy(false)
    }
  }

  function cancel() {
    if (!settings) return
    setDraft(draftOf(settings, fixedUnits))
    setChecked(false)
    setServerErrors({})
  }

  async function reset() {
    setResetBusy(true)
    setResetError("")
    const seq = ++requestSeq.current
    try {
      const next = await resetLimitSettings(card)
      if (seq !== requestSeq.current) { setResetting(false); return }
      edits.current += 1
      setSettings(next)
      setDraft(draftOf(next, fixedUnits))
      setChecked(false)
      setServerErrors({})
      setResetting(false)
      toast.success(t("admin.limits.resetDone"))
    } catch (err) {
      if (seq !== requestSeq.current) setResetting(false)
      else setResetError(localizedError(err))
    } finally {
      setResetBusy(false)
    }
  }

  /**
   * The Policy phrase under a published field, in the Policy's own wording. "up to N" is an upper bound: longer is danger, shorter
   * warning. The other phrasings ("after N", "over N", …) are exact promises: any difference is danger.
   * Shown only on a mismatch; never blocks saving.
   */
  function policyNote(field: LimitField, base: number | null, fieldUnits: Unit[]) {
    const period = policyOf(field)
    if (period === undefined) return null
    const { kind, seconds } = period
    const value = formatAmount(field.Kind, seconds, fieldUnits, kind === "upTo")
    if (base === null || Number.isNaN(base) || base === seconds) return null
    const danger = kind !== "upTo" || base > seconds
    const message = kind !== "upTo" ? t(`admin.limits.policy.mismatch.${kind}`, { value }) : t(danger ? "admin.limits.policy.over" : "admin.limits.policy.under", { value })
    return (
      <p data-policy={danger ? "danger" : "warning"} className={cn("flex items-start gap-1 text-xs font-medium", danger ? "text-destructive" : "text-[var(--ib-warn)]")}>
        <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden />
        <span>{message}</span>
      </p>
    )
  }

  function renderField(field: LimitField) {
    const id = `${idPrefix}-${field.Key}`
    const label = t(labelKey(field.Key))
    const entry = draft[field.Key]
    const fieldUnits = allowed(field.Key)
    const amount = parseNumberInput(entry?.text ?? "")
    const count = amount === null || Number.isNaN(amount) ? 0 : amount
    const error = serverErrors[field.Key] ?? clientErrors[field.Key]
    const current = canWrite ? baseOf(entry) : field.Value
    return (
      <div key={field.Key} data-field={field.Key} className="min-w-0 space-y-1">
        <label htmlFor={canWrite ? id : undefined} className="block text-sm font-medium">{label}{canWrite && <span aria-hidden="true" className="ml-1 text-destructive">*</span>}</label>
        {canWrite ? (
          <FieldValidation error={error}>
            <div className="flex flex-wrap items-center gap-2">
              <NumberField id={id} className="w-28 max-w-full" decimal={entry?.unit === "times"} step={entry?.unit === "times" ? 0.1 : undefined} value={entry?.text ?? ""} aria-invalid={Boolean(error)}
                onValue={(text) => edit(field.Key, { text })} />
              {fieldUnits.length > 1 && entry?.unit ? (
                <div className="w-32 max-w-full">
                  <SelectMenu ariaLabel={t("admin.limits.unitLabel", { field: label })} value={entry.unit} className="w-full"
                    onChange={(unit) => edit(field.Key, { unit: unit as Unit })}
                    options={fieldUnits.map((unit) => ({ value: unit, label: tPlural(`admin.limits.unit.${unit}`, count) }))} />
                </div>
              ) : entry?.unit ? (
                <span className="text-sm text-muted-foreground">{tPlural(`admin.limits.unit.${entry.unit}`, count)}</span>
              ) : null}
            </div>
          </FieldValidation>
        ) : (
          <p className="text-sm">{formatAmount(field.Kind, field.Value, fieldUnits)}</p>
        )}
        {field.InPrivacyPolicy && policy.status === "loading" && <Spinner size="sm" className="h-4" />}
        {policyNote(field, current, fieldUnits)}
      </div>
    )
  }

  function renderRow(field: LimitField) {
    const id = `${idPrefix}-${field.Key}`
    const label = t(labelKey(field.Key))
    const entry = draft[field.Key]
    const fieldUnits = allowed(field.Key)
    const amount = parseNumberInput(entry?.text ?? "")
    const count = amount === null || Number.isNaN(amount) ? 0 : amount
    const error = serverErrors[field.Key] ?? clientErrors[field.Key]
    const note = policyNote(field, canWrite ? baseOf(entry) : field.Value, fieldUnits)
    return (
      <div key={field.Key} data-field={field.Key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1">
        <label htmlFor={canWrite ? id : undefined} className="flex min-h-[var(--ib-control-h)] items-center text-sm">{label}</label>
        {canWrite ? (
          <div className="w-52 max-w-full">
            <FieldValidation error={error}>
              <div className="flex items-center justify-end gap-2">
                <NumberField id={id} className="w-20" decimal={entry?.unit === "times"} step={entry?.unit === "times" ? 0.1 : undefined} value={entry?.text ?? ""} aria-invalid={Boolean(error)} onValue={(text) => edit(field.Key, { text })} />
                <div className="w-28 shrink-0">
                  {fieldUnits.length > 1 && entry?.unit ? (
                    <SelectMenu ariaLabel={t("admin.limits.unitLabel", { field: label })} value={entry.unit} className="w-full"
                    onChange={(unit) => edit(field.Key, { unit: unit as Unit })}
                    options={fieldUnits.map((unit) => ({ value: unit, label: tPlural(`admin.limits.unit.${unit}`, count) }))} />
                  ) : entry?.unit ? <span className="text-sm text-muted-foreground">{tPlural(`admin.limits.unit.${entry.unit}`, count)}</span> : null}
                </div>
              </div>
            </FieldValidation>
          </div>
        ) : <p className="flex min-h-[var(--ib-control-h)] items-center justify-end text-sm">{formatAmount(field.Kind, field.Value, fieldUnits)}</p>}
        {(note || (field.InPrivacyPolicy && policy.status === "loading")) && <div className="col-span-2">
          {field.InPrivacyPolicy && policy.status === "loading" && <Spinner size="sm" className="h-4" />}
          {note}
        </div>}
      </div>
    )
  }

  const actions = canWrite && <>
    {/* The kept place of the hidden "Cancel" and "Save" is on the left, so "Reset" stands at the edge. */}
    {settings && !loadError && <CardActions dirty={dirty} busy={saveBusy} saveLabel={t("admin.limits.save")} onSave={() => void save()} onCancel={cancel} />}
    {settings?.Custom && !loadError && <Button type="button" variant="outline" onClick={() => { setResetError(""); setResetting(true) }}>{t("admin.limits.reset")}</Button>}
  </>

  const confirm = <ConfirmDialog
    open={resetting}
    onCancel={() => setResetting(false)}
    tone="danger"
    title={t("admin.limits.resetTitle")}
    description={t("admin.limits.resetBody")}
    cancelLabel={t("admin.limits.cancel")}
    confirmLabel={t("admin.limits.resetConfirm")}
    busy={resetBusy} busyLabel={t("busy.resetting")}
    error={resetError}
    onConfirm={() => void reset()}
  />

  const reserve = !settings || loadError
    ? <div data-testid="limit-reserve" className="flex flex-col" style={{ minHeight: reservedHeight(groups, canWrite) }}>
      {loadError ? <LoadError className="flex-1" message={t("admin.limits.loadError")} error={loadError.cause} onRetry={() => void load()} />
        : <LoadingArea className="flex-1" label={t("admin.loading")} />}
    </div>
    : null
  const notes = <>
    {policy.status === "error" && <LoadError compact message={t("admin.limits.policyLoadError")} error={policy.cause} onRetry={() => void loadPolicy()} />}
    {settings?.Ignored && <p role="status" className="text-sm text-muted-foreground">{t("admin.limits.ignored")}</p>}
  </>
  const fieldsOf = (group: LimitGroup) => group.keys.map((key) => byKey.get(key)).filter((field): field is LimitField => !!field)

  if (frames) return (
    <section aria-label={title} className="flex flex-col gap-4">
      <div className="flex min-h-[var(--ib-control-h)] flex-wrap items-center gap-2">
        {description && <p className="m-0 text-sm text-muted-foreground">{description}</p>}
        <div className="ib-form-card__actions">{actions}</div>
      </div>
      {reserve ?? <>
        {notes}
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {twoColumns(groups).map((column, side) => <div key={side} className="flex min-w-0 flex-col gap-4">
            {column.map((group) => fieldsOf(group).length > 0 && (
              <FormCard key={group.titleKey ?? group.keys[0]} title={group.titleKey ? t(group.titleKey) : title}>{fieldsOf(group).map(renderRow)}</FormCard>
            ))}
          </div>)}
        </div>
      </>}
      {confirm}
    </section>
  )

  return (
    <FormCard title={title} help={description} actions={actions}>
        {loadError ? (
          <div data-testid="limit-reserve" className="flex flex-col" style={{ minHeight: reservedHeight(groups, canWrite) }}>
            <LoadError className="flex-1" message={t("admin.limits.loadError")} error={loadError.cause} onRetry={() => void load()} />
          </div>
        ) : !settings ? (
          <div data-testid="limit-reserve" className="flex flex-col" style={{ minHeight: reservedHeight(groups, canWrite) }}>
            <LoadingArea className="flex-1" label={t("admin.loading")} />
          </div>
        ) : (
          <>
            {policy.status === "error" && <LoadError compact message={t("admin.limits.policyLoadError")} error={policy.cause} onRetry={() => void loadPolicy()} />}
            {settings.Ignored && <p role="status" className="text-sm text-muted-foreground">{t("admin.limits.ignored")}</p>}
            {groups.map((group, index) => {
              const groupFields = group.keys.map((key) => byKey.get(key)).filter((field): field is LimitField => !!field)
              if (groupFields.length === 0) return null
              return (
                <section key={group.titleKey ?? index} className="space-y-3">
                  {group.titleKey && <h3 className="text-sm font-semibold">{t(group.titleKey)}</h3>}
                  <FormRow>{groupFields.map(renderField)}</FormRow>
                </section>
              )
            })}
          </>
        )}

      {confirm}
    </FormCard>
  )
}
