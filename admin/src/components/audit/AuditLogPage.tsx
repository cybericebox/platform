"use client"
import { Details, DetailsSplit } from "@ui/page/Details"
import { opensRow } from "@ui/table/IndexTable"
import { hasMessage } from "@/i18n/hasMessage"
import { t } from "@/i18n/t"
import { useT } from "@/i18n/useT"
import { useCachedState } from "@/lib/pageCache"
import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { auditExportPath, getAuditFacets, listAuditLog, AUDIT_PAGE_SIZE, type AuditFacets, type AuditFilters, type AuditRecord } from "@/api/auditLog"
import { apiGetBlob } from "@/api/client"
import { ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import { PageMenu } from "@/components/ui/page-menu"
import { PageHeader } from "@/components/ui/page-header"
import { TableState, TableWrap, Th, TimeText } from "@ui/table/DsTable"
import { useUrlState } from "@/lib/useUrlState"
import { formatListDateTime } from "@/lib/locale"
import { shortDateTime } from "@ui/table/shortDate"
import { auditOutcome, auditSubject, auditVerb, type AuditOutcome } from "@/lib/auditAction"
import { saveFile } from "@/lib/csv"
import { rightLabel } from "@/lib/accessModel"
import { auditTargetLink } from "@/lib/auditTarget"
import { useDebounced } from "@/lib/useDebounced"
import { useUserNames } from "@/lib/userNames"
import { useRole } from "@/lib/useRole"
import { FilterBar } from "@ui/table/FilterBar"
import { ColumnsMenu } from "@ui/table/ColumnsMenu"
import { useTableView } from "@ui/table/view"
import { TablePagination } from "@ui/table/table-pagination"
import { useCursorTrail } from "@ui/table/useCursorTrail"
import { SearchInput } from "@ui/table/search-input"
import { ResetFilters } from "@ui/table/ResetFilters"
import { bagFromUrl, chosen, isComplete, serializeCond, urlKey, withoutKey, type FilterBag, type FilterDef } from "@ui/table/filters"

const METHODS = ["POST", "PUT", "PATCH", "DELETE", "GET"] as const
const STATUS_FILTERS = ["2xx", "3xx", "4xx", "5xx", "403", "409"] as const

const kindName = (kind: string) => hasMessage(`admin.audit.target.${kind}`) ? t(`admin.audit.target.${kind}`) : kind
/** A right in words; an entry made before the current rights keeps its code. */
const rightText = (right: string) => hasMessage(`admin.access.right.${right.replaceAll(".", "_")}`) ? rightLabel(right) : right

const OUTCOME_TONE: Record<AuditOutcome, BadgeTone> = { done: "ok", refused: "warn", notDone: "warn", failed: "danger" }

// «YYYY-MM-DDTHH:mm» wall clock of the picker -> RFC3339 instant. «to» is inclusive, so it covers its whole minute.
const toInstant = (local: string, endOfMinute = false) => {
  if (!local) return ""
  const at = new Date(local)
  if (Number.isNaN(at.getTime())) return ""
  if (endOfMinute) at.setSeconds(59)
  return at.toISOString().replace(/\.\d{3}Z$/, "Z")
}

const FILTER_KEYS = ["actor", "permission", "kind", "status", "period", "route", "method"]
type Shown = { key: string; rows: AuditRecord[]; next: string; total: number | null }
const DEFAULT_COLUMNS = ["time", "actor", "what", "target", "outcome"]
const COLUMNS = [...DEFAULT_COLUMNS, "permission", "route"]
// A phone row is three lines: what with its outcome, the object, then who and when; the rest is in the opened row.
const PHONE: Record<string, "main" | "end" | "sub" | "hide" | undefined> = { what: "main", outcome: "end", target: "sub", permission: "hide", route: "hide" }

const fieldName = (field: string) => hasMessage(`admin.audit.field.${field}`) ? t(`admin.audit.field.${field}`) : field

/** What a request changed: "field: was → now"; what was removed or only just made shows its one value, a secret only its name. */
function AuditChanges({ changes }: { changes: AuditRecord["Changes"] }) {
  const t = useT()
  if (!changes || changes.length === 0) return <span className="text-muted-foreground">—</span>
  return <ul className="flex flex-col gap-0.5">{changes.map((change) => <li key={change.Field} className="whitespace-normal">
    <span className="font-medium text-foreground">{fieldName(change.Field)}</span>{": "}
    {change.Redacted ? <span className="text-muted-foreground">{t("admin.audit.changes.hidden")}</span>
      : change.Before && change.After ? <><span className="text-muted-foreground line-through">{change.Before}</span>{" → "}<span className="text-foreground">{change.After}</span></>
      : <span className="text-foreground">{change.Before || change.After || t("admin.audit.changes.empty")}</span>}
  </li>)}</ul>
}

function ExportMenu({ filters, disabled }: { filters: AuditFilters; disabled: boolean }) {
  return <PageMenu disabled={disabled} onExport={async () => {
    const { blob, filename } = await apiGetBlob(auditExportPath(filters))
    saveFile(blob, filename ?? "audit-log.csv")
  }} />
}

/** The objects of an entry by their kept names; only what still exists is a link. */
function AuditTargets({ targets }: { targets: AuditRecord["Targets"] }) {
  // An object with no name says nothing: it is left out.
  const named = targets?.filter((target) => target.Name) ?? []
  if (!named.length) return <span className="text-muted-foreground">—</span>
  return <ul className="flex min-w-0 flex-col gap-0.5">{named.map((target) => {
    const kind = kindName(target.Kind)
    const link = auditTargetLink(target)
    const name = target.Name
    return <li key={target.Kind + target.ID} className="min-w-0 truncate" data-overflow-tip={`${kind}: ${name}`}>
      <span className="text-muted-foreground">{kind}: </span>
      {!link ? <span className="text-foreground">{name}</span>
        : link.external ? <a href={link.href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{name}</a>
        : <Link href={link.href} className="text-primary hover:underline">{name}</Link>}
    </li>
  })}</ul>
}

/** One entry in words; its technical side (the request, the permission, what changed) opens beside the table. */
function AuditRow({ row, cols, actor, open, onToggle }: { row: AuditRecord; cols: readonly string[]; actor: string; open: boolean; onToggle: () => void }) {
  const t = useT()
  const what = t("admin.audit.what", { verb: t(`admin.audit.verb.${auditVerb(row.Method, row.Route)}`), subject: t(`admin.audit.subject.${auditSubject(row.Permission, row.Route)}`) })
  const outcome = auditOutcome(row.ResponseStatus)
  const cell = (column: string) => {
    switch (column) {
      case "time": return <TimeText iso={row.CreatedAt}>{formatListDateTime(row.CreatedAt)}</TimeText>
      case "actor": return <Link href={`/users/detail?id=${encodeURIComponent(row.ActorID)}`} className="font-medium hover:underline">{actor}</Link>
      case "what": return what
      case "target": return <AuditTargets targets={row.Targets} />
      case "permission": return rightText(row.Permission)
      case "route": return <span className="font-mono text-xs">{row.Method} {row.Route}</span>
      default: return <Badge tone={OUTCOME_TONE[outcome]} size="sm">{t(`admin.audit.outcome.${outcome}`)}</Badge>
    }
  }
  return <tr aria-selected={open} className="cursor-pointer" onClick={(event) => { if (opensRow(event)) onToggle() }}>
    {cols.map((column) => <td key={column} className={column === "time" ? "ib-table__dim" : column === "what" ? "ib-table__primary" : undefined} data-label={column === "what" ? undefined : t(`admin.audit.col.${column}`)} data-phone={PHONE[column]}>{cell(column)}</td>)}
    <td className="ib-table__actions"><Button type="button" variant="ghost" size="icon" aria-expanded={open} aria-label={t("admin.audit.detailsOf", { what })} onClick={onToggle} className="text-muted-foreground"><ChevronRight aria-hidden="true" className="h-4 w-4" /></Button></td>
  </tr>
}

/** The technical side of one entry, beside the table. */
function AuditDetails({ row, actor, onClose }: { row: AuditRecord; actor: string; onClose: () => void }) {
  const t = useT()
  const what = t("admin.audit.what", { verb: t(`admin.audit.verb.${auditVerb(row.Method, row.Route)}`), subject: t(`admin.audit.subject.${auditSubject(row.Permission, row.Route)}`) })
  return <Details title={what} meta={`${actor} · ${shortDateTime(row.CreatedAt, { seconds: true })}`} onClose={onClose}>
    <dl className="flex flex-col gap-3 text-sm">
      <div><dt className="text-muted-foreground">{t("admin.audit.col.target")}</dt><dd><AuditTargets targets={row.Targets} /></dd></div>
      <div><dt className="text-muted-foreground">{t("admin.audit.col.changes")}</dt><dd><AuditChanges changes={row.Changes} /></dd></div>
      <div><dt className="text-muted-foreground">{t("admin.audit.col.route")}</dt><dd className="break-all font-mono text-xs leading-5">{row.Method} {row.Route}</dd></div>
      <div><dt className="text-muted-foreground">{t("admin.audit.col.permission")}</dt><dd>{rightText(row.Permission)}</dd></div>
      <div><dt className="text-muted-foreground">{t("admin.audit.col.code")}</dt><dd className="tabular-nums">{row.ResponseStatus}</dd></div>
    </dl>
  </Details>
}

export function AuditLogPage({ slices }: { slices?: React.ReactNode }) {
  const t = useT()
  const { can } = useRole()
  // What the filters are chosen from; without it they are only not offered.
  const [facets, setFacets] = useState<AuditFacets | null>(null)
  useEffect(() => {
    let active = true
    getAuditFacets().then((next) => { if (active) setFacets(next) }).catch(() => { /* the rest of the page works */ })
    return () => { active = false }
  }, [])
  const seesPeople = can("users.read")
  const defs = useMemo<FilterDef[]>(() => {
    const choice = (key: string, label: string, options: FilterDef["options"]): FilterDef => ({ key, label, type: "choice", ops: ["in"], options })
    const routes = [...new Set((facets?.Routes ?? []).map((route) => route.Route))].sort()
    return [
      ...(seesPeople ? [{ key: "actor", label: t("admin.audit.col.actor"), type: "person" } as const] : []),
      choice("permission", t("admin.audit.col.permission"), (facets?.Permissions ?? []).map((value) => ({ value, label: rightText(value) }))),
      choice("kind", t("admin.audit.filter.kindLabel"), (facets?.TargetKinds ?? []).map((value) => ({ value, label: kindName(value) }))),
      choice("status", t("admin.audit.filter.status"), STATUS_FILTERS.map((value) => ({ value, label: t(`admin.audit.filter.status_${value}`) }))),
      { key: "period", label: t("admin.audit.col.time"), type: "date" },
      choice("route", t("admin.audit.col.route"), routes.map((value) => ({ value, label: value }))),
      choice("method", t("admin.audit.filter.method"), METHODS.map((value) => ({ value, label: value === "GET" ? t("admin.audit.filter.methodGet") : value }))),
    ]
  }, [t, facets, seesPeople])
  const [url, setUrl] = useUrlState({ q: "", page: "1", at: "", size: "", ...Object.fromEntries(FILTER_KEYS.map((key) => [urlKey(key), ""])) } as Record<string, string>)
  const [pinned, setPinned] = useState<string[]>([])
  const bag = bagFromUrl(url, defs)
  const setBag = (next: FilterBag) => setUrl({ page: "1", at: "", ...Object.fromEntries(FILTER_KEYS.map((key) => [urlKey(key), serializeCond(next[key])])) })
  const [search, setSearch] = useState(url.q)
  const name = useDebounced(search.trim())
  useEffect(() => { if (name !== url.q) setUrl({ q: name, page: "1", at: "" }) }, [name, url.q, setUrl])
  const period = bag.period
  const fromDay = isComplete(period) && period.op !== "before" ? period.v[0] ?? "" : ""
  const toDay = isComplete(period) ? (period.op === "before" ? period.v[0] : period.op === "between" ? period.v[1] ?? "" : "") : ""
  const [reload, setReload] = useState(0)
  // The shown rows stay on screen while a changed filter loads, so the table never flashes empty.
  const [data, setData] = useCachedState<Shown | null>("audit", null)
  const [failure, setFailure] = useState<{ key: string; cause: unknown } | null>(null)
  // Answers of anything but the latest request are dropped.
  const latest = useRef(0)

  const from = toInstant(fromDay ? `${fromDay}T00:00` : "")
  const to = toInstant(toDay ? `${toDay}T23:59` : "", true)
  const badRange = !!from && !!to && to < from
  const filters: AuditFilters = {
    actorID: chosen(bag, "actor"), permission: chosen(bag, "permission"), route: chosen(bag, "route"), method: chosen(bag, "method"), status: chosen(bag, "status"),
    targetKind: chosen(bag, "kind"), targetName: name ? [name] : [], from: from ? [from] : [], to: to ? [to] : [],
  }
  const query = JSON.stringify(filters)
  const { cols, update: updateView, reset: resetView, changed: viewChanged, view } = useTableView({ table: "admin.audit", allKeys: COLUMNS, identity: "time", defaultCols: DEFAULT_COLUMNS, remote: false })
  const page = Math.max(1, Number(url.page) || 1)
  const pageSize = Number(url.size || view.size) || AUDIT_PAGE_SIZE
  const at = url.at
  const key = `${query}|${pageSize}|${at}|${reload}`

  useEffect(() => {
    if (badRange) { latest.current++; return }
    const request = ++latest.current
    listAuditLog(JSON.parse(query) as AuditFilters, at, pageSize)
      .then((answer) => { if (request === latest.current) { setData({ key, rows: answer.Items, next: answer.NextCursor, total: answer.Total }); setFailure(null) } })
      .catch((cause) => { if (request === latest.current) setFailure({ key, cause }) })
  }, [key, query, at, pageSize, badRange, setData])

  const shown = data?.key === key ? data : null
  const trail = useCursorTrail({
    viewKey: `admin.audit:${query}|${pageSize}`, on: true, page, at, next: shown?.next || null, total: shown?.total ?? null,
    step: async (cursor) => {
      const answer = await listAuditLog(filters, cursor ?? "", pageSize)
      return { next: answer.NextCursor || null, total: answer.Total }
    },
    go: (to, start) => setUrl({ page: String(to), at: start }),
  })

  const failed = failure?.key === key ? failure : null
  const refreshing = !badRange && !failed && data?.key !== key
  const loaded = data?.rows
  const filtered = Object.values(filters).some((values) => values.length > 0)
  const names = useUserNames((loaded ?? []).map((row) => row.ActorID))
  // Newest first, as the server pages it: sorting would reorder only the page shown.
  const rows = data?.rows ?? []
  const [openRow, setOpenRow] = useState<string | null>(null)
  const picked = rows.find((row) => row.ID === openRow)
  const actorOf = (row: AuditRecord) => names[row.ActorID]?.name ?? row.ActorID.slice(0, 8)
  const state = failed ? "error" : !data ? "loading" : rows.length === 0 ? "empty" : null

  const { me } = useRole()
  // "Today" is the local day the page was opened on.
  const [todayDay] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10))
  const presetsActive = { mine: !!me && chosen(bag, "actor").join() === me.ID, errors: chosen(bag, "status").join() === "5xx", today: isComplete(period) && period.op === "after" && period.v[0] === todayDay }
  const reset = () => { setSearch(""); setBag({}) }
  const filterControls = <>
    <SearchInput value={search} onChange={setSearch} label={t("admin.audit.search")} />
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("admin.audit.presets")}>
      <Button type="button" variant={presetsActive.mine ? "default" : "outline"} aria-pressed={presetsActive.mine} disabled={!me} onClick={() => me && setBag(presetsActive.mine ? withoutKey(bag, "actor") : { ...bag, actor: { op: "in", v: [me.ID] } })}>{t("admin.audit.preset.mine")}</Button>
      <Button type="button" variant={presetsActive.errors ? "default" : "outline"} aria-pressed={presetsActive.errors} onClick={() => setBag(presetsActive.errors ? withoutKey(bag, "status") : { ...bag, status: { op: "in", v: ["5xx"] } })}>{t("admin.audit.preset.errors")}</Button>
      <Button type="button" variant={presetsActive.today ? "default" : "outline"} aria-pressed={presetsActive.today} onClick={() => setBag(presetsActive.today ? withoutKey(bag, "period") : { ...bag, period: { op: "after", v: [todayDay] } })}>{t("admin.audit.preset.today")}</Button>
    </div>
    <FilterBar defs={defs} bag={bag} onChange={setBag} pinned={pinned} onPinned={setPinned} />
    <ResetFilters active={filtered && state !== "empty"} onReset={reset} />
    <span className="ml-auto"><ColumnsMenu cols={cols} allKeys={COLUMNS} identity="time" label={(column) => t(`admin.audit.col.${column}`)} onChange={(next) => updateView({ cols: next })} onReset={resetView} resettable={viewChanged} /></span>
    {badRange && <p id="audit-range-error" role="alert" className="text-xs text-destructive">{t("admin.audit.filter.rangeError")}</p>}
  </>

  return (
    <div className="ib-index">
      <PageHeader title={t("admin.nav.audit")}        actions={<ExportMenu filters={filters} disabled={!data || badRange} />} />
      {slices}

      <DetailsSplit details={picked ? <AuditDetails key={picked.ID} row={picked} actor={actorOf(picked)} onClose={() => setOpenRow(null)} /> : null}>
      <TableWrap fill label={t("admin.audit.table")} rows={10} className="min-h-0"
        toolbar={<div role="group" aria-label={t("admin.audit.filter.groupLabel")} className="flex w-full flex-wrap items-center gap-2">{filterControls}</div>} footer={<TablePagination page={page} pageSize={pageSize} total={trail.total} cursor={{ hasNext: !!shown?.next }} busy={refreshing && !!data} unknown={!data || !!failed} onPage={trail.goToPage}
          onPageSize={(size) => { updateView({ size: String(size) }); setUrl({ size: String(size), page: "1", at: "" }) }} />}>
        <table aria-label={t("admin.audit.table")} aria-busy={refreshing} className="ib-table ib-table--cards ib-table--rows">
          <thead><tr>{cols.map((column) => <Th key={column}>{t(`admin.audit.col.${column}`)}</Th>)}<Th className="w-10"><span className="sr-only">{t("admin.audit.details")}</span></Th></tr></thead>
          {state ? <TableState colSpan={cols.length + 1} kind={state}
            message={state === "error" ? t("admin.audit.loadError") : t(filtered ? "admin.audit.emptyFiltered" : "admin.audit.empty")} picture={filtered ? "search" : "table"} onReset={filtered ? reset : undefined}
            error={failed?.cause} onRetry={() => setReload((value) => value + 1)} /> : (
            <tbody>
              {rows.map((row) => <AuditRow key={row.ID} row={row} cols={cols} actor={actorOf(row)} open={openRow === row.ID} onToggle={() => setOpenRow((current) => current === row.ID ? null : row.ID)} />)}
            </tbody>
          )}
        </table>
      </TableWrap>
      </DetailsSplit>
    </div>
  )
}
