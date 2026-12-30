"use client"

import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useState } from "react"
import { ApiError } from "@/api/client"
import { checkBrainInference, getBrainInference, resetBrainInference, setBrainInference, type BrainInference, type BrainInferenceCheck } from "@/api/brain"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { Field } from "@/components/agents/AgentDialogs"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DotChoice } from "@ui/table/dot-choice"
import { Input } from "@/components/ui/input"
import { LoadError } from "@/components/ui/load-error"
import { PasswordInput } from "@/components/ui/password-input"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { Wizard } from "@/components/ui/wizard"
import { localizedError } from "@/i18n/apiError"
import { ChevronRight, RotateCcw } from "lucide-react"
import { useCachedState } from "@/lib/pageCache"
import { changeOf, draftOf, draftProblems, keyAgain, KINDS, kindOf, type Draft, type KindID } from "./inferenceForm"

/** The address as the line shows it: the host is what tells servers apart. */
function host(address: string) {
  try { return new URL(address).host } catch { return address }
}

/** Where the models of Cyber Brain come from: one line, and the dialog that changes it. Hidden when the brain has no such setting. */
export function BrainModels() {
  const t = useT()
  const [data, setData] = useCachedState<BrainInference | null>("brain-models", null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [editing, setEditing] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetError, setResetError] = useState("")
  // Somebody else saved while the dialog was open: it starts again from what is stored now.
  const [taken, setTaken] = useState(0)
  const stale = useCallback(async () => {
    try { setData(await getBrainInference()); setTaken((n) => n + 1) } catch (cause) { setError({ cause }) }
  }, [setData])

  const load = useCallback(async () => {
    try { setData(await getBrainInference()); setError(null) } catch (cause) { setError({ cause }) }
  }, [setData])
  useEffect(() => { queueMicrotask(() => void load()) }, [load])

  async function reset() {
    if (!data) return
    setResetBusy(true)
    setResetError("")
    try {
      setData(await resetBrainInference(data.Revision))
      setResetting(false)
      setEditing(false)
      toast.success(t("admin.brain.models.reset.done"))
    } catch (err) { setResetError(localizedError(err)); void load() } finally { setResetBusy(false) }
  }

  if (data && !data.Supported) return null
  const line = !data ? "" : data.Source === "none" ? t("admin.brain.models.none")
    : data.Source === "default" ? t("admin.brain.models.default", { model: data.Model })
      : t("admin.brain.models.custom", { address: host(data.BaseURL), model: data.Model })

  return <AnalyticsBlock title={t("admin.brain.models.title")} actions={data?.Changeable &&
    <Button type="button" variant="outline" onClick={() => { setTaken(0); setEditing(true) }}>{t("admin.brain.models.change")}</Button>}>
    {!data ? error ? <LoadError compact message={t("admin.brain.models.loadError")} error={error.cause} onRetry={() => void load()} /> : <LoadingArea compact label={t("admin.loading")} />
      : <p className="break-words text-sm">{line}</p>}
    {data && !data.Changeable && <p className="mt-1 text-xs text-muted-foreground">{t("admin.brain.models.locked")}</p>}
    {editing && data && <ModelsDialog key={taken} now={data} taken={taken > 0} onStale={() => void stale()}
      onReset={data.Source === "custom" ? () => { setResetError(""); setResetting(true) } : undefined} onClose={() => { setEditing(false); void load() }} onDone={(next) => { setData(next); setEditing(false); toast.success(t("admin.brain.models.saved")) }} />}
    <ConfirmDialog open={resetting} onCancel={() => { if (!resetBusy) setResetting(false) }} tone="danger" title={t("admin.brain.models.reset.title")} description={t("admin.brain.models.reset.body")}
      confirmLabel={t("admin.brain.models.reset.confirm")} busy={resetBusy} busyLabel={t("busy.saving")} error={resetError} onConfirm={() => void reset()} />
  </AnalyticsBlock>
}

type Refused = Partial<Record<"Protocol" | "BaseURL" | "AccessKey" | "Model" | "RoleModels", string>>

export function ModelsDialog({ now, taken, onClose, onDone, onStale, onReset }: {
  now: BrainInference
  /** The values shown were saved by somebody else while the form was open. */
  taken?: boolean
  onClose: () => void
  onDone: (next: BrainInference) => void
  onStale?: () => void
  /** Back to the default models; absent when they are the default already. */
  onReset?: () => void
}) {
  const t = useT()
  const [draft, setDraft] = useState<Draft>(() => draftOf(now))
  const [checked, setChecked] = useState(false)
  const [refused, setRefused] = useState<Refused>({})
  const [result, setResult] = useState<BrainInferenceCheck | null>(null)
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(taken ? t("admin.brain.models.taken") : "")
  const [machinesOpen, setMachinesOpen] = useState(!!draft.machines)
  // A kind with its own well-known address keeps it folded until it is another one.
  const [addressOpen, setAddressOpen] = useState(false)

  const problems = draftProblems(now, draft)
  // A stored key never follows the models to another address or protocol: it has to be typed again.
  const anew = now.KeySet && keyAgain(now, draft)
  const shown = (field: "BaseURL" | "AccessKey" | "Model") => refused[field] || (checked && problems[field]
    ? t(problems[field] === "https" ? "admin.brain.models.https" : field === "AccessKey" && anew ? "admin.brain.models.reason.KEY_REQUIRED" : "admin.brain.models.required") : "")
  const known = kindOf(draft.kind).address
  const addressShown = addressOpen || !known || draft.address !== known || !!shown("BaseURL")

  function patch(next: Partial<Draft>) {
    setDraft((old) => ({ ...old, ...next }))
    setRefused({})
    setResult(null)
    setError("")
  }
  function pick(id: KindID) {
    const before = kindOf(draft.kind), after = kindOf(id)
    patch({ kind: id, ...(!draft.address || draft.address === before.address ? { address: after.address } : {}) })
  }

  /** A refusal that names a field stands at that field, any other one under the form. */
  function refuse(err: unknown) {
    const context = err instanceof ApiError ? (err.body as { Status?: { Context?: { field?: unknown; reason?: unknown } } } | null)?.Status?.Context : undefined
    const field = typeof context?.field === "string" ? context.field : ""
    if (!field) { setError(localizedError(err)); return }
    const reason = typeof context?.reason === "string" ? context.reason : ""
    const text = REASONS.includes(reason) ? t(`admin.brain.models.reason.${reason as (typeof REASONS)[number]}`) : localizedError(err)
    if (field === "Protocol" || field === "RoleModels" || field === "Preset") setError(text)
    else setRefused({ [field]: text })
  }

  async function check() {
    setChecked(true)
    if (Object.keys(problems).length) return
    setChecking(true)
    setError("")
    setRefused({})
    setResult(null)
    try { setResult(await checkBrainInference(changeOf(now, draft))) } catch (err) { refuse(err) } finally { setChecking(false) }
  }

  async function submit() {
    setBusy(true)
    setError("")
    setRefused({})
    try {
      onDone(await setBrainInference(changeOf(now, draft), now.Revision))
    } catch (err) {
      setBusy(false)
      if (err instanceof ApiError && err.code === TAKEN && onStale) onStale()
      else refuse(err)
    }
  }

  const offered = result?.Offered ?? []
  return <Wizard title={t("admin.brain.models.title")} submitLabel={t("admin.brain.models.save")} busy={busy} busyLabel={t("busy.saving")} error={error} dirty={JSON.stringify(draft) !== JSON.stringify(draftOf(now))} onSubmit={submit} onClose={onClose} steps={[
    { key: "models", title: t("admin.brain.models.title"), check: () => { setChecked(true); return !Object.keys(problems).length }, content: <div className="grid gap-4">
      <div role="radiogroup" aria-labelledby="brain-models-kind-label" className="grid gap-1">
        <span id="brain-models-kind-label" className="text-sm font-medium text-foreground">{t("admin.brain.models.kind")}</span>
        {KINDS.map((kind) => <DotChoice key={kind.id} name="brain-models-kind" label={t(`admin.brain.models.kind.${kind.id}`)} checked={draft.kind === kind.id} onPick={() => pick(kind.id)} />)}
      </div>
      {addressShown
        ? <Field id="brain-models-address" label={t("admin.brain.models.address")} required error={shown("BaseURL")}>
          <Input id="brain-models-address" value={draft.address} autoComplete="off" spellCheck={false} placeholder="https://models.example.com" onChange={(event) => { setAddressOpen(true); patch({ address: event.target.value }) }} />
        </Field>
        : <button type="button" className={FOLDED} aria-expanded="false" onClick={() => setAddressOpen(true)}><ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />{t("admin.brain.models.address.folded", { address: host(known) })}</button>}
      <Field id="brain-models-key" label={t("admin.brain.models.key")} required={keyAgain(now, draft) && kindOf(draft.kind).needsKey} error={shown("AccessKey")}>
        <PasswordInput id="brain-models-key" writeOnly={!draft.key} value={draft.key} autoComplete="new-password" spellCheck={false} placeholder={!now.KeySet ? "" : t(anew ? "admin.brain.models.keyAgain" : "admin.brain.models.keySet")} onChange={(event) => patch({ key: event.target.value })} />
      </Field>
      <Field id="brain-models-model" label={t("admin.brain.models.model")} required error={shown("Model")}>
        <Input id="brain-models-model" maxLength={200} value={draft.model} list="brain-models-offered" autoComplete="off" spellCheck={false} onChange={(event) => patch({ model: event.target.value })} />
      </Field>
      <datalist id="brain-models-offered">{offered.map((model) => <option key={model} value={model} />)}</datalist>
      {machinesOpen
        ? <Field id="brain-models-machines" label={t("admin.brain.models.machines")}>
          <Input id="brain-models-machines" maxLength={200} value={draft.machines} list="brain-models-offered" autoComplete="off" spellCheck={false} placeholder={draft.model} onChange={(event) => patch({ machines: event.target.value })} />
        </Field>
        : <button type="button" className={FOLDED} aria-expanded="false" onClick={() => setMachinesOpen(true)}><ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />{t("admin.brain.models.machines.folded", { model: draft.model || "—" })}</button>}
      <div className="grid justify-items-start gap-2">
        <Button type="button" variant="outline" busy={checking} busyLabel={t("busy.checking")} onClick={() => void check()}>{t("admin.brain.models.check")}</Button>
        {result && <ul role="status" className="grid gap-1 text-sm">
          {result.Checks.map((one) => <li key={one.Model} className={one.Problem ? "text-destructive" : "text-[var(--ib-ok)]"}>{one.Model}: {t(`admin.brain.models.problem.${one.Problem || "none"}`)}</li>)}
        </ul>}
      </div>
      {onReset && <button type="button" className={FOLDED} disabled={busy} onClick={onReset}><RotateCcw aria-hidden="true" className="h-4 w-4 shrink-0" />{t("admin.brain.models.reset")}</button>}
    </div> },
  ]} />
}

/** A part of the form that is folded: its name and what it holds now. */
const FOLDED = "flex min-w-0 items-center gap-1 justify-self-start break-all text-left text-sm font-medium hover:underline"

/** The code of a change somebody else was faster with. */
const TAKEN = 73631

const REASONS = ["PROTOCOL_REQUIRED", "ADDRESS_REQUIRED", "ADDRESS_INVALID", "ADDRESS_NOT_ALLOWED", "KEY_REQUIRED", "KEY_INVALID", "MODEL_REQUIRED", "MODEL_INVALID", "PRESET_INVALID", "ROLE_UNKNOWN"] as const satisfies readonly string[] as readonly string[]
