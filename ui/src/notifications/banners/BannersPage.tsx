"use client"
import { toast } from "@host/components/ui/toast"
import { useT } from "@host/i18n/useT"
import { MoreHorizontal, Pencil, Plus, Power, Trash2 } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@ui/controls/dropdown-menu"
import { useMemo, useState } from "react"
import { t } from "@host/i18n/t"
import { getLocale } from "@host/lib/language"
import { useSavedDraft } from "@host/lib/useSavedDraft"
import { Checkbox } from "@host/components/ui/checkbox"
import { Button, dangerIconClass } from "@host/components/ui/button"
import { Badge } from "@host/components/ui/badge"
import { FieldLabel } from "@host/components/ui/field-label"
import { ConfirmDialog } from "@host/components/ui/confirm-dialog"
import { DateTimePicker } from "@host/components/ui/date-time-picker"
import { FormDialog } from "@host/components/ui/form-dialog"
import { Input } from "@host/components/ui/input"
import { Switch } from "@host/components/ui/switch"
import { HoverTooltip } from "@host/components/ui/hover-tooltip"
import { cn } from "@host/utils/cn"
import type { FilterDef } from "../../table/filters"
import { IndexTable } from "../../table/IndexTable"
import { localFacets, localPage, matchChoice, type LocalSpec } from "../../table/localList"
import { useIndexList, type ColumnDef } from "../../table/useIndexList"
import { useRowSaves } from "../../table/useRowSaves"
import { SelectMenu } from "../../controls/select-menu"
import { Textarea } from "../../controls/textarea"
import { BANNER_LABEL_MAX, BANNER_TEXT_MAX, type Banner, type BannerInput, type BannerLevel, type BannerSource, type BannerTargetMode, type BannerTargetSite } from "./model"

const LEVELS: BannerLevel[] = ["info", "warning", "critical"]
const LEVEL_CHIP: Record<BannerLevel, string> = {
  info: "bg-[var(--ib-soft)] text-[var(--ib-ink)]",
  warning: "bg-[var(--ib-warn-bg)] text-[var(--ib-warn)]",
  critical: "bg-[var(--ib-danger-bg)] text-[var(--ib-danger)]",
}

const TARGET_SITES: BannerTargetSite[] = ["main", "id", "admin", "exercises", "event"]

type Form = { targetMode: BannerTargetMode; targetSites: BannerTargetSite[]; targetEventIDs: string[]; text: string; linkURL: string; linkLabel: string; level: BannerLevel; from: string; to: string; dismissible: boolean; audience: Banner["Audience"]; active: boolean }
const EMPTY_FORM: Form = { targetMode: "all", targetSites: [], targetEventIDs: [], text: "", linkURL: "", linkLabel: "", level: "info", from: "", to: "", dismissible: true, audience: "everyone", active: true }

const pad = (value: number) => String(value).padStart(2, "0")
// The picker works with wall-clock "YYYY-MM-DDTHH:mm"; the API with ISO instants.
function toLocal(iso: string | null): string {
  if (!iso) return ""
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? "" : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}
function toISO(local: string): string | null {
  if (!local) return null
  const date = new Date(local)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function toForm(banner: Banner): Form {
  return { targetMode: banner.TargetMode === "selected" ? "selected" : "all", targetSites: banner.TargetSites ?? [], targetEventIDs: banner.TargetEventIDs ?? [], text: banner.Text, linkURL: banner.LinkURL ?? "", linkLabel: banner.LinkLabel ?? "", level: banner.Level, from: toLocal(banner.ActiveFrom), to: toLocal(banner.ActiveTo), dismissible: banner.Dismissible, audience: banner.Audience, active: banner.IsActive }
}

// Targets are sent only where the site lets a banner choose them.
function toInput(form: Form, targeting: boolean): BannerInput {
  return { ...(targeting ? { TargetMode: form.targetMode, TargetSites: form.targetMode === "selected" ? form.targetSites : [], TargetEventIDs: form.targetMode === "selected" ? form.targetEventIDs : [] } : {}), Text: form.text.trim(), LinkURL: form.linkURL.trim(), LinkLabel: form.linkLabel.trim(), Level: form.level, ActiveFrom: toISO(form.from), ActiveTo: toISO(form.to), Dismissible: form.dismissible, Audience: form.audience, IsActive: form.active }
}

function linkValid(url: string): boolean {
  const value = url.trim()
  return value.length <= 500 && (value === "" || (value.startsWith("/") && !value.startsWith("//")) || /^https?:\/\//i.test(value))
}

const BANNER_STATE_KEY = {
  active: "ui.notif.banners.stateActive",
  inactive: "ui.notif.banners.stateInactive",
  ended: "ui.notif.banners.stateEnded",
  scheduled: "ui.notif.banners.stateScheduled",
} as const

function windowLabel(banner: Banner, date?: (iso: string) => string): string {
  const fmt = date ?? ((iso: string) => new Date(iso).toLocaleString(getLocale(), { dateStyle: "short", timeStyle: "short" }))
  if (!banner.ActiveFrom && !banner.ActiveTo) return t("ui.notif.banners.windowAlways")
  return `${banner.ActiveFrom ? fmt(banner.ActiveFrom) : "…"} — ${banner.ActiveTo ? fmt(banner.ActiveTo) : "…"}`
}

// The state a reader expects: a switched-on banner whose window is over has ended, one whose window has not begun is
// scheduled; only a banner inside its window (or without one) is shown on the sites now.
export function bannerState(banner: Pick<Banner, "IsActive" | "ActiveFrom" | "ActiveTo">, now = Date.now()): "active" | "inactive" | "ended" | "scheduled" {
  if (!banner.IsActive) return "inactive"
  if (banner.ActiveTo && new Date(banner.ActiveTo).getTime() <= now) return "ended"
  if (banner.ActiveFrom && new Date(banner.ActiveFrom).getTime() > now) return "scheduled"
  return "active"
}

function targetSummary(banner: Pick<Banner, "TargetMode" | "TargetSites" | "TargetEventIDs">): string {
  if (banner.TargetMode !== "selected") return t("ui.notif.banners.targets.all")
  const parts = (banner.TargetSites ?? []).map((site) => t(`ui.notif.banners.targets.site.${site}`))
  if (banner.TargetEventIDs?.length) parts.push(t("ui.notif.banners.targets.eventCount", { count: banner.TargetEventIDs.length }))
  return parts.join(t("ui.notif.banners.targets.separator"))
}

const SUMMARY_SITES: BannerTargetSite[] = ["main", "id", "admin", "exercises", "event"]

/** How many banners are on screen now on each site: a banner inside its window that targets all sites or the site. Event-picked banners show on the event site only. */
export function bannersBySite(banners: Pick<Banner, "IsActive" | "ActiveFrom" | "ActiveTo" | "TargetMode" | "TargetSites">[], now = Date.now()): Record<BannerTargetSite, number> {
  const counts = Object.fromEntries(SUMMARY_SITES.map((site) => [site, 0])) as Record<BannerTargetSite, number>
  for (const banner of banners) {
    if (bannerState(banner, now) !== "active") continue
    for (const site of SUMMARY_SITES) {
      if (banner.TargetMode !== "selected" || (banner.TargetSites ?? []).includes(site)) counts[site] += 1
    }
  }
  return counts
}

function BannerDialog({ source, banner, onClose, onSaved }: { source: BannerSource; banner: Banner | "new"; onClose: () => void; onSaved: (saved: Banner, close: boolean) => void }) {
  const t = useT()
  const targeting = !!source.eventPicker
  const { draft: form, setDraft: setForm, dirty, accept } = useSavedDraft(banner === "new" ? EMPTY_FORM : toForm(banner), (value: Form) => toInput(value, targeting))
  const [serverFields, setServerFields] = useState<Partial<Record<keyof Form, string>>>({})
  const [textTouched, setTextTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const set = <K extends keyof Form>(key: K, value: Form[K]) => { setServerFields((current) => ({ ...current, [key]: undefined, ...(key === "from" ? { to: undefined } : {}), ...(key === "targetSites" || key === "targetEventIDs" ? { targetMode: undefined } : {}) })); setForm((current) => ({ ...current, [key]: value })) }

  const textError = serverFields.text || (textTouched && !form.text.trim() ? t("ui.notif.banners.textRequired") : form.text.length > BANNER_TEXT_MAX ? t("ui.form.maxLength", { max: BANNER_TEXT_MAX }) : "")
  const linkError = serverFields.linkURL || (!linkValid(form.linkURL) ? t("ui.notif.banners.linkInvalid") : "")
  const labelError = serverFields.linkLabel || (form.linkLabel.length > BANNER_LABEL_MAX ? t("ui.form.maxLength", { max: BANNER_LABEL_MAX }) : "")
  const rangeInvalid = form.from !== "" && form.to !== "" && new Date(form.to) <= new Date(form.from)
  const targetInvalid = form.targetMode === "selected" && form.targetSites.length === 0 && form.targetEventIDs.length === 0
  const valid = form.text.trim() !== "" && form.text.length <= BANNER_TEXT_MAX && form.linkLabel.length <= BANNER_LABEL_MAX && linkValid(form.linkURL) && !rangeInvalid && !targetInvalid

  async function save() {
    if (busy || !valid || (banner !== "new" && !dirty)) return
    const submitted = toInput(form, targeting)
    setBusy(true)
    setError("")
    try {
      const saved = banner === "new" ? await source.create(submitted) : await source.update(banner.ID, submitted)
      toast.success(t("ui.notif.banners.saved"))
      onSaved(saved, accept(toForm(saved), submitted))
    } catch (cause) {
      const field = source.errorField(cause)
      if (field) {
        const message = field === "text" ? t("ui.notif.banners.textRequired") : field === "linkLabel" ? t("ui.form.maxLength", { max: BANNER_LABEL_MAX }) : field === "linkURL" ? t("ui.notif.banners.linkInvalid") : field === "to" ? t("ui.notif.banners.rangeInvalid") : t("ui.notif.banners.targets.required")
        setServerFields({ [field]: message })
      } else setError(source.failure(cause))
    } finally {
      setBusy(false)
    }
  }

  const label = "mb-1 block text-sm font-medium text-(--ib-body)"
  return (
    <FormDialog title={t(banner === "new" ? "ui.notif.banners.create" : "ui.notif.banners.edit")} description={source.texts.scopeHint} busy={busy} onClose={onClose}
      footer={<>
        <Button variant="outline" disabled={busy} onClick={onClose}>{t("ui.cancel")}</Button>
        <Button busy={busy} busyLabel={t("ui.busy.saving")} disabled={!valid || (banner !== "new" && !dirty)} onClick={() => void save()}>{t("ui.notif.banners.save")}</Button>
      </>}>
        <div className="space-y-4">
          <div>
            <FieldLabel required htmlFor="banner-text">{t("ui.notif.banners.text")}</FieldLabel>
            <Textarea id="banner-text" aria-invalid={Boolean(textError)} aria-describedby={textError ? "banner-text-error" : undefined} onBlur={() => setTextTouched(true)} rows={3} value={form.text} maxLength={BANNER_TEXT_MAX} onChange={(event) => set("text", event.target.value)} />
            {textError && <p id="banner-text-error" role="alert" className="mt-1 text-xs text-(--ib-danger)">{textError}</p>}
            <p className="mt-1 text-right text-xs text-(--ib-dim)">{form.text.length} / {BANNER_TEXT_MAX}</p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="banner-link" className={label}>{t("ui.notif.banners.linkUrl")}</label>
              <Input id="banner-link" value={form.linkURL} onChange={(event) => set("linkURL", event.target.value)} placeholder="https://… / /path" aria-invalid={Boolean(linkError)} aria-describedby={linkError ? "banner-link-error" : undefined} />
              {linkError && <p id="banner-link-error" role="alert" className="mt-1 text-xs text-(--ib-danger)">{linkError}</p>}
            </div>
            <div>
              <label htmlFor="banner-label" className={label}>{t("ui.notif.banners.linkLabel")}</label>
              <Input aria-invalid={Boolean(labelError)} aria-describedby={labelError ? "banner-label-error" : undefined} id="banner-label" value={form.linkLabel} maxLength={BANNER_LABEL_MAX} onChange={(event) => set("linkLabel", event.target.value)} />
              {labelError && <p id="banner-label-error" role="alert" className="mt-1 text-xs text-(--ib-danger)">{labelError}</p>}
            </div>
            <div>
              <span className={label}>{t("ui.notif.banners.level")}</span>
              <SelectMenu value={form.level} onChange={(value) => set("level", value as BannerLevel)} ariaLabel={t("ui.notif.banners.level")} options={LEVELS.map((level) => ({ value: level, label: t(`ui.notif.banners.level.${level}`) }))} className="w-full" />
            </div>
            <div>
              <span className={label}>{t("ui.notif.banners.audience")}</span>
              <SelectMenu value={form.audience} onChange={(value) => set("audience", value as Form["audience"])} ariaLabel={t("ui.notif.banners.audience")} options={source.audiences.map((value) => ({ value, label: t(`ui.notif.banners.audience.${value}`) }))} className="w-full" />
            </div>
            <div>
              <span className={label}>{t("ui.notif.banners.activeFrom")}</span>
              <DateTimePicker value={form.from} onChange={(value) => set("from", value)} allowClear aria-label={t("ui.notif.banners.activeFrom")} />
            </div>
            <div>
              <span className={label}>{t("ui.notif.banners.activeTo")}</span>
              <DateTimePicker aria-invalid={rangeInvalid || Boolean(serverFields.to)} aria-describedby={rangeInvalid || serverFields.to ? "banner-range-error" : undefined} value={form.to} onChange={(value) => set("to", value)} allowClear aria-label={t("ui.notif.banners.activeTo")} />
              {(rangeInvalid || serverFields.to) && <p id="banner-range-error" role="alert" className="mt-1 text-xs text-(--ib-danger)">{t("ui.notif.banners.rangeInvalid")}</p>}
            </div>
          </div>
          {targeting && <fieldset aria-invalid={targetInvalid || Boolean(serverFields.targetMode)} aria-describedby={targetInvalid || serverFields.targetMode ? "banner-target-error" : undefined} className="space-y-3 rounded-md border border-(--ib-line) p-3">
            <legend className="px-1 text-sm font-medium">{t("ui.notif.banners.targets.title")}</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {(["all", "selected"] as const).map((mode) => <label key={mode} className="flex items-center gap-2 text-sm">
                <input type="radio" name="banner-target-mode" value={mode} checked={form.targetMode === mode} onChange={() => set("targetMode", mode)} className="h-4 w-4 accent-(--ib-action)" />
                {t(`ui.notif.banners.targets.${mode}`)}
              </label>)}
            </div>
            {form.targetMode === "selected" && <>
              <div className="grid gap-2 sm:grid-cols-2">
                {TARGET_SITES.map((site) => <Checkbox key={site} checked={form.targetSites.includes(site)} label={t(`ui.notif.banners.targets.site.${site}`)} onChange={() => set("targetSites", form.targetSites.includes(site) ? form.targetSites.filter((item) => item !== site) : [...form.targetSites, site])} />)}
              </div>
              <div className="space-y-2">
                <p className="text-xs text-(--ib-dim)">{t("ui.notif.banners.targets.eventsHint")}</p>
                {source.eventPicker?.(form.targetEventIDs, (ids) => set("targetEventIDs", ids))}
              </div>
              {(targetInvalid || serverFields.targetMode) && <p id="banner-target-error" role="alert" className="text-xs text-(--ib-danger)">{t("ui.notif.banners.targets.required")}</p>}
            </>}
            {/* «everywhere» is already said by the choice above */}
            {form.targetMode === "selected" && <p className="text-xs text-(--ib-dim)">{targetSummary({ TargetMode: form.targetMode, TargetSites: form.targetSites, TargetEventIDs: form.targetEventIDs })}</p>}
          </fieldset>}
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <label className="flex items-center gap-2 text-sm text-(--ib-body)"><Switch checked={form.dismissible} onCheckedChange={(value) => set("dismissible", value)} aria-label={t("ui.notif.banners.dismissible")} />{t("ui.notif.banners.dismissible")}</label>
            <label className="flex items-center gap-2 text-sm text-(--ib-body)"><Switch checked={form.active} onCheckedChange={(value) => set("active", value)} aria-label={t("ui.notif.banners.isActive")} />{t("ui.notif.banners.isActive")}</label>
          </div>
          <div>
            <span className={label}>{t("ui.notif.banners.preview")}</span>
            <div className="overflow-hidden rounded-md border border-(--ib-line)" data-testid="banner-preview">
              {source.preview({ Text: form.text || t("ui.notif.banners.previewText"), LinkURL: form.linkURL, LinkLabel: form.linkLabel, Level: form.level, Dismissible: form.dismissible })}
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-(--ib-danger)">{error}</p>}
        </div>
    </FormDialog>
  )
}

// With the row's three actions every set fits a 1440 screen beside the menu (1150 px).
const COLUMNS = [{ key: "text", width: 200 }, { key: "level", width: 135 }, { key: "window", width: 240 }, { key: "targets", width: 140 }, { key: "audience", width: 155 }, { key: "state", width: 130 }]
// Without the column of targets the others are narrower, so that the whole row fits a panel 1200px wide.
const NARROW: Record<string, number> = { text: 270, level: 130, window: 250, audience: 210, state: 140 }
const STATES = ["active", "scheduled", "ended", "inactive"] as const
const rowKey = (banner: Banner) => banner.ID
const levelLabel = (banner: Banner) => t(`ui.notif.banners.level.${banner.Level}`)
const stateLabel = (banner: Banner) => t(BANNER_STATE_KEY[bannerState(banner)])
const SPEC: LocalSpec<Banner> = {
  search: (banner) => banner.Text,
  sort: {
    text: (banner) => banner.Text, level: (banner) => LEVELS.indexOf(banner.Level), window: (banner) => Date.parse(banner.ActiveFrom ?? "") || 0, targets: targetSummary,
    audience: (banner) => t(`ui.notif.banners.audience.${banner.Audience}`), state: (banner) => STATES.indexOf(bannerState(banner)),
  },
  match: {
    state: (banner, cond) => matchChoice([bannerState(banner)], cond),
    level: (banner, cond) => matchChoice([banner.Level], cond),
    site: (banner, cond) => matchChoice(banner.TargetMode === "selected" ? banner.TargetSites ?? [] : TARGET_SITES, cond),
    audience: (banner, cond) => matchChoice([banner.Audience], cond),
  },
}

export function BannersPage({ source }: { source: BannerSource }) {
  const t = useT()
  const { canWrite } = source
  const targeting = !!source.eventPicker
  const [editing, setEditing] = useState<Banner | "new" | null>(null)
  const [removing, setRemoving] = useState<Banner | null>(null)
  const [removeBusy, setRemoveBusy] = useState(false)
  const [removeError, setRemoveError] = useState("")
  const saves = useRowSaves<Banner>(rowKey, async (banner) => {
    const saved = await source.update(banner.ID, toInput(toForm(banner), targeting))
    toast.success(t("ui.notif.banners.saved"))
    return saved
  })
  const defs = useMemo<FilterDef[]>(() => [
    { key: "state", label: t("ui.notif.banners.state"), type: "choice", ops: ["in"], options: STATES.map((value) => ({ value, label: t(BANNER_STATE_KEY[value]) })) },
    { key: "level", label: t("ui.notif.banners.level"), type: "choice", ops: ["in"], options: LEVELS.map((value) => ({ value, label: t(`ui.notif.banners.level.${value}`) })) },
    ...(targeting ? [{ key: "site", label: t("ui.notif.banners.targets.title"), type: "choice" as const, ops: ["in" as const], options: TARGET_SITES.map((value) => ({ value, label: t(`ui.notif.banners.targets.site.${value}`) })) }] : []),
    { key: "audience", label: t("ui.notif.banners.audience"), type: "choice", ops: ["in"], options: source.audiences.map((value) => ({ value, label: t(`ui.notif.banners.audience.${value}`) })) },
  ], [t, targeting, source.audiences])
  const list = useIndexList<Banner>({
    table: source.table, scope: source.scope, columns: targeting ? COLUMNS : COLUMNS.filter((column) => column.key !== "targets").map((column) => ({ ...column, width: NARROW[column.key] })), identity: "text", defs, defaultSort: { key: "state", dir: "asc" }, rowId: rowKey,
    fetch: async (query) => { await saves.settled(); const all = await source.list(); saves.remember(all, rowKey); return localPage(all, query, SPEC) },
  })
  const columns: ColumnDef<Banner>[] = ([
    { key: "text", label: t("ui.notif.banners.text"), sort: "text", width: 200, cell: (banner) => <span data-overflow-tip={banner.Text} className={cn("block truncate", targeting && "max-md:whitespace-normal")}>{banner.Text}</span> },
    { key: "level", label: t("ui.notif.banners.level"), sort: "level", firstDesc: true, width: 135, cell: (banner) => <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium", LEVEL_CHIP[banner.Level])}>{levelLabel(banner)}</span> },
    { key: "window", label: t("ui.notif.banners.window"), sort: "window", firstDesc: true, width: 240, dim: true, cell: (banner: Banner) => windowLabel(banner, source.date) },
    ...(targeting ? [{ key: "targets", label: t("ui.notif.banners.targets.title"), sort: "targets", width: 140, cell: (banner: Banner) => <span data-overflow-tip={targetSummary(banner)} className="block truncate">{targetSummary(banner)}</span> }] : []),
    { key: "audience", label: t("ui.notif.banners.audience"), sort: "audience", width: 155, cell: (banner) => t(`ui.notif.banners.audience.${banner.Audience}`) },
    { key: "state", label: t("ui.notif.banners.state"), sort: "state", width: 130, cell: targeting ? (banner) => <Badge tone={bannerState(banner) === "active" ? "ok" : "neutral"}>{stateLabel(banner)}</Badge> : stateLabel },
  ] satisfies ColumnDef<Banner>[]).map((column) => targeting ? column : { ...column, width: NARROW[column.key] })

  // A panel with its own name line takes the page's action there; one without page titles gets it at the end of the toolbar.
  const bare = source.frame !== undefined
  const create = canWrite ? <Button onClick={() => setEditing("new")}><Plus aria-hidden="true" className="h-4 w-4" />{t("ui.notif.banners.create")}</Button> : undefined

  const rowActionsOf = (banner: Banner) => [
    { key: "edit", label: t("ui.notif.banners.edit"), Icon: Pencil, danger: false, run: () => setEditing(banner) },
    { key: "power", label: t(banner.IsActive ? "ui.notif.banners.deactivate" : "ui.notif.banners.activate"), Icon: Power, danger: false, run: () => saves.change(list.patch, banner, { IsActive: !banner.IsActive }) },
    { key: "delete", label: t("ui.notif.banners.delete"), Icon: Trash2, danger: true, run: () => { setRemoveError(""); setRemoving(banner) } },
  ]

  async function remove() {
    if (!removing) return
    setRemoveBusy(true)
    setRemoveError("")
    try {
      await source.remove(removing.ID)
      toast.success(t("ui.notif.banners.deleted"))
      setRemoving(null)
      list.reload()
    } catch (cause) {
      setRemoveError(source.failure(cause))
    } finally {
      setRemoveBusy(false)
    }
  }

  return (
    <div className={cn("ib-index", source.frame)}>
      {source.lineAction ? source.lineAction(create) : bare && <h1 className="sr-only">{source.texts.title}</h1>}
      <IndexTable<Banner> bare={bare} list={list} columns={columns} identity="text" title={source.texts.title} rowId={rowKey} rowLabel={(banner) => banner.Text} defs={defs}
        facets={async (def, others) => localFacets(await source.list(), def, others, SPEC)}
        searchLabel={t("ui.notif.banners.search")} emptyLabel={t("ui.notif.banners.notFound")} emptyInitialLabel={t(canWrite ? "ui.notif.banners.empty" : "ui.notif.banners.emptyReadonly")} errorLabel={t("ui.notif.banners.loadError")}
        actionsLabel={t("ui.notif.banners.actions")} actionsWidth={150}
        actions={create}
        emptyAction={create}
        toolbarEnd={bare && !source.lineAction ? create : undefined}
        rowActions={canWrite ? (banner) => <>
          <span className="flex justify-end gap-2 max-sm:hidden">
            {rowActionsOf(banner).map(({ key, label, Icon, danger, run }) => <HoverTooltip key={key} text={label}><Button variant="ghost" size="icon" className={cn(danger && dangerIconClass)} aria-label={label} onClick={run}><Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" /></Button></HoverTooltip>)}
          </span>
          {/* A phone has no room for three icons beside the text. */}
          <span className="flex justify-end sm:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={t("ui.notif.banners.actionsOf", { name: banner.Text })}><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {rowActionsOf(banner).map(({ key, label, Icon, run }) => <DropdownMenuItem key={key} onSelect={run}><Icon className="mr-2 h-4 w-4" aria-hidden="true" />{label}</DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        </> : undefined} />
      {editing && <BannerDialog source={source} banner={editing} onClose={() => setEditing(null)} onSaved={(saved, close) => { setEditing(close ? null : saved); list.reload() }} />}
      <ConfirmDialog
        open={removing !== null}
        onCancel={() => setRemoving(null)}
        tone="danger"
        title={t("ui.notif.banners.deleteTitle")}
        description={source.texts.deleteBody}
        confirmLabel={t("ui.notif.banners.delete")}
        busy={removeBusy} busyLabel={t("ui.busy.deleting")}
        error={removeError}
        onConfirm={() => void remove()}
      >
        {removing && <p className="truncate text-sm font-medium text-(--ib-body)">{removing.Text}</p>}
      </ConfirmDialog>
    </div>
  )
}
