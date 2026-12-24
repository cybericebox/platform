"use client"
import { useT } from "@/i18n/useT"
import { useCachedState } from "@/lib/pageCache"
import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { auditExportPath, listAuditLog, type AuditFilters, type AuditRecord } from "@/api/auditLog"
import { apiGetBlob } from "@/api/client"
import { ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { LoadError } from "@/components/ui/load-error"
import { Spinner } from "@/components/ui/spinner"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import { PageMenu } from "@/components/ui/page-menu"
import { PageHeader } from "@/components/ui/page-header"
import { TableState, TableWrap, Th, TimeText } from "@/components/common/DsTable"
import { useUrlState } from "@/lib/useUrlState"
import { formatDateTime } from "@/lib/locale"
import { auditOutcome, auditSubject, auditVerb, type AuditOutcome } from "@/lib/auditAction"
import { saveFile } from "@/lib/csv"
import { parseAuditTarget } from "@/lib/auditTarget"
import { useUserNames } from "@/lib/userNames"
import { useRole } from "@/lib/useRole"
import { AuditUserFilter, type PickedUser } from "./AuditUserFilter"
import { FilterBar } from "@/components/table/FilterBar"
import { ColumnsMenu } from "@/components/table/ColumnsMenu"
import { useTableView } from "@/components/table/view"
import { ResetFilters } from "@/components/table/ResetFilters"
import { bagFromUrl, isComplete, serializeCond, urlKey, withoutKey, type FilterBag, type FilterDef } from "@/components/table/filters"

const METHODS = ["POST", "PUT", "PATCH", "DELETE", "GET"] as const
const STATUS_FILTERS = ["2xx", "3xx", "4xx", "5xx", "403", "409"] as const
// Kind tokens the daemon handlers set explicitly; route-param kinds (userID, id, ...) are typed by hand.
const TARGET_KINDS = ["event", "team", "user", "agent", "test-lab", "exercise", "challenge", "device"]

const OUTCOME_TONE: Record<AuditOutcome, BadgeTone> = { done: "ok", refused: "warn", notDone: "warn", failed: "danger" }

// «YYYY-MM-DDTHH:mm» wall clock of the picker -> RFC3339 instant. «to» is inclusive, so it covers its whole minute.
const toInstant = (local: string, endOfMinute = false) => {
  if (!local) return ""
  const at = new Date(local)
  if (Number.isNaN(at.getTime())) return ""
  if (endOfMinute) at.setSeconds(59)
  return at.toISOString().replace(/\.\d{3}Z$/, "Z")
}

type Shown = { key: string; rows: AuditRecord[]; next: string; total: number | null }
const COLUMNS = ["time", "actor", "what", "target", "outcome"] as const

/** What a request changed: "field: was → now"; a secret or an unlisted field shows only its name. */
function AuditChanges({ changes }: { changes: AuditRecord["Changes"] }) {
  const t = useT()
  if (!changes || changes.length === 0) return <span className="text-muted-foreground">—</span>
  return <ul className="flex flex-col gap-0.5">{changes.map((change) => <li key={change.Field} className="whitespace-normal">
    <span className="font-medium text-foreground">{change.Field}</span>{": "}
    {change.Redacted ? <span className="text-muted-foreground">{t("admin.audit.changes.hidden")}</span>
      : <><span className="text-muted-foreground line-through">{change.Before || t("admin.audit.changes.empty")}</span>{" → "}<span className="text-foreground">{change.After || t("admin.audit.changes.empty")}</span></>}
  </li>)}</ul>
}

function ExportMenu({ filters, disabled }: { filters: AuditFilters; disabled: boolean }) {
  return <PageMenu disabled={disabled} onExport={async () => {
    const { blob, filename } = await apiGetBlob(auditExportPath(filters))
    saveFile(blob, filename ?? "audit-log.csv")
  }} />
}

function AuditTarget({ target }: { target: string }) {
  const t = useT()
  if (!target) return <span className="text-muted-foreground">—</span>
  return <div className="flex flex-col gap-0.5">
    {parseAuditTarget(target).map((part) => {
      const kind = TARGET_KINDS.includes(part.kind) ? t(`admin.audit.target.${part.kind}`) : part.kind
      const label = `${kind} ${part.id.length > 12 ? part.id.slice(0, 8) : part.id}`.trim()
      return part.href
        ? part.external
          ? <a key={part.kind + part.id} href={part.href} className="text-primary hover:underline">{label}</a>
          : <Link key={part.kind + part.id} href={part.href} className="text-primary hover:underline">{label}</Link>
        : <span key={part.kind + part.id} className="text-foreground">{label}</span>
    })}
  </div>
}

/** One entry in words; its technical side (the request, the permission, what changed) opens under it. */
function AuditRow({ row, cols, actor, open, onToggle }: { row: AuditRecord; cols: readonly string[]; actor: string; open: boolean; onToggle: () => void }) {
  const t = useT()
  const what = t("admin.audit.what", { verb: t(`admin.audit.verb.${auditVerb(row.Method, row.Route)}`), subject: t(`admin.audit.subject.${auditSubject(row.Permission, row.Route)}`) })
  const outcome = auditOutcome(row.ResponseStatus)
  const cell = (column: string) => {
    switch (column) {
      case "time": return <TimeText iso={row.CreatedAt}>{formatDateTime(row.CreatedAt)}</TimeText>
      case "actor": return <Link href={`/users/detail?id=${encodeURIComponent(row.ActorID)}`} className="font-medium hover:underline">{actor}</Link>
      case "what": return what
      case "target": return <AuditTarget target={row.Target} />
      default: return <Badge tone={OUTCOME_TONE[outcome]} size="sm">{t(`admin.audit.outcome.${outcome}`)}</Badge>
    }
  }
  return <>
    <tr>
      {cols.map((column) => <td key={column} className={column === "time" ? "ib-table__dim" : column === "what" ? "ib-table__primary" : undefined} data-label={column === "what" ? undefined : t(`admin.audit.col.${column}`)}>{cell(column)}</td>)}
      <td className="ib-table__actions"><Button type="button" variant="ghost" size="icon" aria-expanded={open} aria-label={t("admin.audit.detailsOf", { what })} onClick={onToggle} className="text-muted-foreground"><ChevronDown aria-hidden="true" className={open ? "h-4 w-4 rotate-180" : "h-4 w-4"} /></Button></td>
    </tr>
    {open && <tr><td colSpan={cols.length + 1} className="!h-auto !whitespace-normal bg-[var(--ib-table-head)] !py-3">
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">{t("admin.audit.col.changes")}</dt><dd><AuditChanges changes={row.Changes} /></dd>
        <dt className="text-muted-foreground">{t("admin.audit.col.route")}</dt><dd className="break-all font-mono text-xs leading-5">{row.Method} {row.Route}</dd>
        <dt className="text-muted-foreground">{t("admin.audit.col.permission")}</dt><dd className="font-mono text-xs leading-5">{row.Permission}</dd>
        <dt className="text-muted-foreground">{t("admin.audit.col.code")}</dt><dd className="font-mono text-xs leading-5">{row.ResponseStatus}</dd>
      </dl>
    </td></tr>}
  </>
}

export function AuditLogPage() {
  const t = useT()
  const { can } = useRole()
  // The filters are chips (the table standard, filters in the address as f.<key>); the person stays a picker: names, not ids.
  const defs = useMemo<FilterDef[]>(() => [
    { key: "permission", label: t("admin.audit.col.permission"), type: "text", ops: ["contains"] },
    { key: "route", label: t("admin.audit.col.route"), type: "text", ops: ["contains"] },
    { key: "method", label: t("admin.audit.filter.method"), type: "choice", single: true, ops: ["in"], options: METHODS.map((value) => ({ value, label: value === "GET" ? t("admin.audit.filter.methodGet") : value })) },
    { key: "status", label: t("admin.audit.filter.status"), type: "choice", single: true, ops: ["in"], options: STATUS_FILTERS.map((value) => ({ value, label: t(`admin.audit.filter.status_${value}`) })) },
    { key: "kind", label: t("admin.audit.filter.kindLabel"), type: "choice", single: true, ops: ["in"], options: TARGET_KINDS.map((kind) => ({ value: kind, label: t(`admin.audit.target.${kind}`) })) },
    { key: "targetID", label: t("admin.audit.filter.targetIDLabel"), type: "text", ops: ["is"] },
    { key: "period", label: t("admin.audit.col.time"), type: "date" },
  ], [t])
  const [url, setUrl] = useUrlState({ actor: "", actorName: "", ...Object.fromEntries(defs.map((def) => [urlKey(def.key), ""]))  })
  const [pinned, setPinned] = useState<string[]>([])
  const bag = bagFromUrl(url, defs)
  const setBag = (next: FilterBag) => setUrl(Object.fromEntries(defs.map((def) => [urlKey(def.key), serializeCond(next[def.key])])))
  const first = (key: string) => (isComplete(bag[key]) ? bag[key].v[0] : "")
  const permission = first("permission")
  const route = first("route")
  const targetID = first("targetID")
  const method = first("method")
  const status = first("status")
  const targetKind = first("kind")
  const period = bag.period
  const fromDay = isComplete(period) && period.op !== "before" ? period.v[0] ?? "" : ""
  const toDay = isComplete(period) ? (period.op === "before" ? period.v[0] : period.op === "between" ? period.v[1] ?? "" : "") : ""
  const user: PickedUser | null = url.actor ? { id: url.actor, name: url.actorName || url.actor.slice(0, 8) } : null
  const [reload, setReload] = useState(0)
  // The shown rows stay on screen while a changed filter loads, so the table never flashes empty.
  const [data, setData] = useCachedState<Shown | null>("audit", null)
  const [failure, setFailure] = useState<{ key: string; cause: unknown } | null>(null)
  const [more, setMore] = useState<{ key: string; loading: boolean; error: unknown } | null>(null)
  // Answers of anything but the latest request are dropped.
  const latest = useRef(0)

  const from = toInstant(fromDay ? `${fromDay}T00:00` : "")
  const to = toInstant(toDay ? `${toDay}T23:59` : "", true)
  const badRange = !!from && !!to && to < from
  const actorID = user?.id ?? ""
  const filters: AuditFilters = { actorID, permission, route, method, status, from, to, targetKind, targetID }
  const key = `${JSON.stringify(filters)}|${reload}`

  useEffect(() => {
    if (badRange) { latest.current++; return }
    const request = ++latest.current
    const query: AuditFilters = { actorID, permission, route, method, status, from, to, targetKind, targetID }
    listAuditLog(query)
      .then((page) => { if (request === latest.current) { setData({ key, rows: page.Items, next: page.NextCursor, total: page.Total }); setFailure(null) } })
      .catch((cause) => { if (request === latest.current) setFailure({ key, cause }) })
  }, [key, badRange, actorID, permission, route, method, status, from, to, targetKind, targetID, setData])

  const loadMore = () => {
    if (!data?.next || data.key !== key) return
    const request = ++latest.current
    const cursor = data.next
    setMore({ key, loading: true, error: null })
    listAuditLog(filters, cursor)
      .then((page) => {
        if (request !== latest.current) return
        setData((current) => current && current.key === key ? { ...current, rows: [...current.rows, ...page.Items.filter((item) => !current.rows.some((row) => row.ID === item.ID))], next: page.NextCursor } : current)
        setMore(null)
      })
      .catch((cause) => { if (request === latest.current) setMore({ key, loading: false, error: cause }) })
  }

  const failed = failure?.key === key ? failure : null
  const refreshing = !badRange && !failed && data?.key !== key
  const moreState = more?.key === key ? more : null
  const loaded = data?.rows
  const filtered = Object.values(filters).some(Boolean)
  const names = useUserNames((loaded ?? []).map((row) => row.ActorID))
  // Newest first, as the server pages it: sorting would reorder only the part loaded so far.
  const rows = data?.rows ?? []
  const { cols, update: updateView, reset: resetView, changed: viewChanged } = useTableView({ table: "admin.audit", allKeys: COLUMNS, identity: "time", defaultCols: COLUMNS, remote: false })
  const [openRow, setOpenRow] = useState<string | null>(null)
  const state = failed ? "error" : !data ? "loading" : rows.length === 0 ? "empty" : null

  const { me } = useRole()
  // "Today" is the local day the page was opened on.
  const [todayDay] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10))
  const presetsActive = { mine: !!me && url.actor === me.ID, errors: status === "5xx", today: isComplete(period) && period.op === "after" && period.v[0] === todayDay }
  const reset = () => { setUrl({ actor: "", actorName: "", ...Object.fromEntries(defs.map((def) => [urlKey(def.key), ""])) }) }
  const filterControls = <>
    {can("users.read") && <AuditUserFilter value={user} onChange={(picked) => setUrl({ actor: picked?.id ?? "", actorName: picked?.name ?? "" })} />}
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("admin.audit.presets")}>
      <Button type="button" variant={presetsActive.mine ? "default" : "outline"} aria-pressed={presetsActive.mine} disabled={!me} onClick={() => me && setUrl(presetsActive.mine ? { actor: "", actorName: "" } : { actor: me.ID, actorName: `${me.FirstName} ${me.LastName}`.trim() || me.Email })}>{t("admin.audit.preset.mine")}</Button>
      <Button type="button" variant={presetsActive.errors ? "default" : "outline"} aria-pressed={presetsActive.errors} onClick={() => setBag(presetsActive.errors ? withoutKey(bag, "status") : { ...bag, status: { op: "in", v: ["5xx"] } })}>{t("admin.audit.preset.errors")}</Button>
      <Button type="button" variant={presetsActive.today ? "default" : "outline"} aria-pressed={presetsActive.today} onClick={() => setBag(presetsActive.today ? withoutKey(bag, "period") : { ...bag, period: { op: "after", v: [todayDay] } })}>{t("admin.audit.preset.today")}</Button>
    </div>
    <FilterBar defs={defs} bag={bag} onChange={setBag} pinned={pinned} onPinned={setPinned} />
    <ResetFilters active={filtered} onReset={reset} />
    <span className="ml-auto"><ColumnsMenu cols={cols} allKeys={COLUMNS} identity="time" label={(column) => t(`admin.audit.col.${column}`)} onChange={(next) => updateView({ cols: next })} onReset={resetView} resettable={viewChanged} /></span>
    {badRange && <p id="audit-range-error" role="alert" className="text-xs text-destructive">{t("admin.audit.filter.rangeError")}</p>}
  </>

  return (
    <div className="ib-index">
      <PageHeader title={t("admin.nav.audit")} help={t("admin.audit.sub")}
        actions={<ExportMenu filters={filters} disabled={!data || badRange} />} />

      <TableWrap fill label={t("admin.audit.table")} rows={10} className="min-h-0"
        toolbar={<div role="group" aria-label={t("admin.audit.filter.groupLabel")} className="flex w-full flex-wrap items-center gap-2">{filterControls}</div>} footer={data?.next || moreState?.error ? <div className="flex shrink-0 items-center justify-center gap-3 text-sm text-muted-foreground">
        {moreState?.error ? <LoadError compact message={t("admin.audit.loadMoreError")} error={moreState.error} onRetry={loadMore} className="min-h-0 w-auto py-0" /> : null}
        {data?.next && !moreState?.error ? (
          <Button type="button" variant="outline" onClick={loadMore} busy={!!moreState?.loading} busyLabel={t("busy.loading")}>{t("admin.audit.showMore")}</Button>
        ) : null}
        <span className="inline-flex w-5 justify-center">{refreshing && !!data && <Spinner size="sm" label={t("admin.table.updating")} />}</span>
      </div> : null}>
        <table aria-label={t("admin.audit.table")} aria-busy={refreshing} className="ib-table ib-table--cards">
          <thead><tr>{cols.map((column) => <Th key={column}>{t(`admin.audit.col.${column}`)}</Th>)}<Th className="w-10"><span className="sr-only">{t("admin.audit.details")}</span></Th></tr></thead>
          {state ? <TableState colSpan={cols.length + 1} kind={state}
            message={state === "error" ? t("admin.audit.loadError") : t(filtered ? "admin.audit.emptyFiltered" : "admin.audit.empty")} picture={filtered ? "search" : "table"} onReset={filtered ? reset : undefined}
            error={failed?.cause} onRetry={() => setReload((value) => value + 1)} /> : (
            <tbody>
              {rows.map((row) => <AuditRow key={row.ID} row={row} cols={cols} actor={names[row.ActorID]?.name ?? row.ActorID.slice(0, 8)} open={openRow === row.ID} onToggle={() => setOpenRow((current) => current === row.ID ? null : row.ID)} />)}
            </tbody>
          )}
        </table>
      </TableWrap>
    </div>
  )
}
