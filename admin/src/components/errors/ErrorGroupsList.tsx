"use client"
import { useT } from "@/i18n/useT"
import Link from "next/link"
import { useCachedState } from "@/lib/pageCache"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { bulkErrorGroups, listErrorGroups, parseReference, setErrorGroupStatus, type BulkErrorAction, ERROR_KINDS, ERROR_STATUSES, type ErrorFilters, type ErrorKind, type ErrorStatus } from "@/api/errorJournal"
import { SortTh, TableState, TableWrap, TimeText } from "@ui/table/DsTable"
import { useFittedWidths } from "@ui/table/useFittedWidths"
import { useUrlState } from "@/lib/useUrlState"
import { TablePagination } from "@ui/table/table-pagination"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ColumnsMenu } from "@ui/table/ColumnsMenu"
import { useTableView } from "@ui/table/view"
import { FilterBar } from "@ui/table/FilterBar"
import { ResetFilters } from "@ui/table/ResetFilters"
import type { FilterBag, FilterDef } from "@ui/table/filters"
import { SearchInput } from "@ui/table/search-input"
import { SelectionBar } from "@ui/table/SelectionBar"
import { tPlural } from "@/i18n/plural"
import { toast } from "@/components/ui/toast"
import { errorOr } from "@/i18n/apiError"
import { formatDateTime, formatNumber } from "@/lib/locale"
import { applyStreamEvent, replaceGroup, type GroupPage } from "@/lib/errorJournal"
import { createStatusQueue } from "@/lib/statusQueue"
import { useErrorStream } from "@/lib/errorStream"
import { useDebounced } from "@/lib/useDebounced"
import { useRole } from "@/lib/useRole"
import { errorGroupHref, errorTitle, KindBadge, kindLabel, StatusSelect } from "./shared"

export const PERIODS = { hour: 3_600_000, day: 86_400_000, week: 7 * 86_400_000, month: 30 * 86_400_000 } as const
const PERIOD_KEYS = Object.keys(PERIODS) as (keyof typeof PERIODS)[]
const COLUMNS = ["title", "kind", "status", "occurrences", "lastSeen", "firstSeen"] as const
const WIDTHS: Record<string, number> = { title: 460, kind: 250, status: 160, occurrences: 120, lastSeen: 180, firstSeen: 180 }
// What, where, how often and the last time; the rest is off until asked for, so the default set fits a 1440 screen.
const DEFAULT_COLUMNS = ["title", "kind", "occurrences", "lastSeen"] as const
const cap = (value: string) => value[0].toUpperCase() + value.slice(1)

export function ErrorGroupsList() {
  const t = useT()
  const { can } = useRole()
  const canWrite = can("platform.errors.write")
  const [url, setUrl] = useUrlState({ q: "", ref: "", kind: "", status: "open", period: "", page: "1", size: "50", sort: "lastSeen", dir: "desc" })
  const kinds = useMemo(() => url.kind.split(",").filter((value): value is ErrorKind => (ERROR_KINDS as readonly string[]).includes(value)), [url.kind])
  // Explicit "all" survives reloads: useUrlState removes empty values, and an absent status defaults to open.
  const statuses = useMemo<ErrorStatus[]>(() => {
    if (url.status === "all" || url.status === "") return []
    const known = url.status.split(",").filter((value): value is ErrorStatus => (ERROR_STATUSES as readonly string[]).includes(value))
    return known.length ? known : ["open"]
  }, [url.status])
  const period = url.period in PERIODS ? url.period : ""
  const [qInput, setQInput] = useState(url.q)
  const q = useDebounced(qInput.trim())
  useEffect(() => { setUrl({ q }) }, [q, setUrl])
  // "Reference number" from a 500 page; an unreadable value filters nothing and is flagged.
  const [refInput, setRefInput] = useState(url.ref)
  const refText = useDebounced(refInput.trim())
  useEffect(() => { setUrl({ ref: refText }) }, [refText, setUrl])
  const request = parseReference(refText)
  const refInvalid = refText !== "" && !request
  const page = Math.max(1, Number(url.page) || 1)
  const pageSize = [25, 50, 100].includes(Number(url.size)) ? Number(url.size) : 50
  const sortField = url.sort
  const sortDir = url.dir === "asc" ? "asc" : "desc"
  const [reload, setReload] = useState(0)
  // Groups that appeared (or came back) since the page was opened; "Show" refetches and clears the count.
  const [newCount, setNewCount] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [pinned, setPinned] = useState<string[]>([])
  const [bulk, setBulk] = useState<BulkErrorAction | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)
  // The last answer stays on screen while the next loads (and while live events change it).
  const [data, setData] = useCachedState<{ key: string; filterKey: string; page: GroupPage } | null>("errors:groups", null)
  const [failure, setFailure] = useState<{ key: string; cause: unknown } | null>(null)

  const kindsKey = kinds.join(",")
  const filterKey = `${kindsKey}|${statuses.join(",")}|${period}|${q}|${request ?? ""}|${pageSize}|${page}`
  const key = `${filterKey}|${reload}`
  const offset = (page - 1) * pageSize

  const currentFilters = useCallback((): ErrorFilters => ({
    kinds, statuses, q, request,
    from: period ? new Date(Date.now() - PERIODS[period as keyof typeof PERIODS]).toISOString() : undefined,
  }), [kinds, statuses, q, request, period])
  const live = useRef({ currentFilters, pageSize, offset })
  useEffect(() => { live.current = { currentFilters, pageSize, offset } })

  useEffect(() => {
    const controller = new AbortController()
    listErrorGroups(currentFilters(), pageSize, offset, controller.signal)
      .then((list) => { setData({ key, filterKey, page: { items: list.Items, total: list.Total } }); setFailure(null) })
      .catch((cause) => { if (!controller.signal.aborted) setFailure({ key, cause }) })
    return () => controller.abort()
  }, [key, filterKey, currentFilters, pageSize, offset, setData])

  // Live: update the page in place. A (re)connect or a break refetches once, quietly.
  const resync = useCallback(() => setReload((value) => value + 1), [])
  const showNew = () => { setNewCount(0); setReload((value) => value + 1) }
  const mode = useErrorStream({
    enabled: can("platform.errors.read"),
    onEvent: (event) => { if (event.New) setNewCount((count) => count + 1); setData((current) => current ? { ...current, page: applyStreamEvent(current.page, event, live.current.currentFilters(), live.current.pageSize, live.current.offset) } : current) },
    onResync: resync,
  })

  const [queue] = useState(() => createStatusQueue({
    patch: setErrorGroupStatus,
    optimistic: (id, next) => setData((current) => current ? { ...current, page: { ...current.page, items: current.page.items.map((g) => g.ID === id ? { ...g, Status: next } : g) } } : current),
    confirmed: (group) => setData((current) => current ? { ...current, page: replaceGroup(current.page, group) } : current),
    failed: (id, back, error) => {
      setData((current) => current ? { ...current, page: { ...current.page, items: current.page.items.map((g) => g.ID === id ? { ...g, Status: back } : g) } } : current)
      toast.error(errorOr(error, t("admin.errors.statusError")))
    },
  }))

  // A quiet resync (reload) never swaps the rows for a loader or an error; only a change of the filters does.
  const stale = data?.filterKey !== filterKey
  const failed = failure?.key === key && stale ? failure : null
  const refreshing = !failed && stale
  const items = useMemo(() => data?.page.items ?? [], [data])
  // The server pages by last seen; a sort reorders the page that is shown.
  const rows = useMemo(() => {
    if (sortField === "lastSeen" && sortDir === "desc") return items
    const factor = sortDir === "asc" ? 1 : -1
    const pick = (g: (typeof items)[number]): string | number =>
      sortField === "kind" ? kindLabel(g.Kind) : sortField === "title" ? errorTitle(g.Title) : sortField === "status" ? g.Status : sortField === "occurrences" ? g.Occurrences : sortField === "firstSeen" ? g.FirstSeenAt : g.LastSeenAt
    return [...items].sort((a, b) => {
      const x = pick(a), y = pick(b)
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * factor
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts come from helpers that read the language, t stands for it
  }, [items, sortField, sortDir, t])
  const allIds = rows.map((group) => group.ID)
  const allSelected = allIds.length > 0 && allIds.every((id) => selected.has(id))
  const toggleOne = (id: string) => setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })
  async function runBulk() {
    if (!bulk) return
    setBulkBusy(true)
    setBulkError(null)
    try {
      const ids = [...selected]
      const results = await bulkErrorGroups(bulk, ids)
      const done = results.filter((r) => r.Ok).length
      if (done < ids.length) toast.error(t("admin.errors.bulk.partial", { done, skipped: ids.length - done }))
      else toast.success(tPlural("admin.errors.bulk.done", done))
      setBulk(null); setSelected(new Set()); setReload((value) => value + 1)
    } catch (err) { setBulkError(errorOr(err, t("admin.errors.bulk.error"))) } finally { setBulkBusy(false) }
  }
  const { cols, update: updateView, reset: resetView, changed: viewChanged } = useTableView({ table: "admin.errors", allKeys: COLUMNS, identity: "title", defaultCols: DEFAULT_COLUMNS, remote: false })
  const box = useRef<HTMLDivElement>(null)
  const drawn = useFittedWidths(box, cols, { widthOf: (column) => WIDTHS[column as keyof typeof WIDTHS], floorOf: (column) => column === "kind" ? WIDTHS.kind : undefined, identity: "title", fixed: canWrite ? 44 : 0 })
  const cell = (group: (typeof items)[number], column: string) => {
    switch (column) {
      case "title": return <span className="block min-w-0">
        <Link href={errorGroupHref(group.ID, request)} data-overflow-tip={group.Title} className="block truncate font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary">{errorTitle(group.Title)}</Link>
        {group.Source && <span className="block truncate font-mono text-xs text-muted-foreground" data-overflow-tip={group.Source}>{group.Source}</span>}
      </span>
      case "kind": return <KindBadge kind={group.Kind} />
      case "status": return <StatusSelect status={group.Status} readOnly={!canWrite} label={t("admin.errors.statusFor", { title: group.Title })} onChange={(next) => queue.set(group.ID, group.Status, next)} />
      case "occurrences": return formatNumber(group.Occurrences)
      default: { const iso = column === "firstSeen" ? group.FirstSeenAt : group.LastSeenAt; return <TimeText iso={iso}>{formatDateTime(iso)}</TimeText> }
    }
  }
  const sort = (field: string) => setUrl({ sort: field, dir: sortField === field && sortDir === "asc" ? "desc" : "asc" })
  const state = failed ? "error" : !data ? "loading" : rows.length === 0 ? "empty" : null
  // The default status (open) is not a filter of the person's own, and "all" only widens it.
  const filtered = !!(kinds.length || (statuses.length && statuses.join() !== "open") || period || q || request)
  const resetFilters = () => { setQInput(""); setRefInput(""); setUrl({ q: "", ref: "", kind: "", status: "open", period: "", page: "1" }) }
  const setPage = (value: number) => setUrl({ page: String(value) })
  const resetPage = () => setUrl({ page: "1" })

  const defs: FilterDef[] = [
    { key: "kind", label: t("admin.errors.filter.kindLabel"), type: "choice", ops: ["in"], options: ERROR_KINDS.map((kind) => ({ value: kind, label: kindLabel(kind) })) },
    { key: "status", label: t("admin.errors.filter.statusLabel"), type: "choice", ops: ["in"], options: ERROR_STATUSES.map((value) => ({ value, label: t(`admin.errors.status.${value}`) })) },
    { key: "period", label: t("admin.errors.filter.periodLabel"), type: "choice", single: true, ops: ["in"], options: PERIOD_KEYS.map((value) => ({ value, label: t(`admin.errors.filter.period${cap(value)}`) })) },
    { key: "ref", label: t("admin.errors.filter.refLabel"), type: "text", ops: ["is"] },
  ]
  const bag: FilterBag = {
    ...(kinds.length ? { kind: { op: "in", v: kinds } } : {}), ...(statuses.length ? { status: { op: "in", v: statuses } } : {}),
    ...(period ? { period: { op: "in", v: [period] } } : {}), ...(refInput.trim() ? { ref: { op: "is", v: [refInput.trim()] } } : {}),
  }
  const setBag = (next: FilterBag) => {
    setRefInput(next.ref?.v[0] ?? "")
    setUrl({ kind: (next.kind?.v ?? []).join(","), status: next.status?.v.join(",") || "all", period: next.period?.v[0] ?? "", page: "1" })
  }
  const toolbar = canWrite && selected.size > 0
    ? <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
      {(["resolve", "ignore", "reopen"] as const).map((action) => <Button key={action} type="button" variant="outline" onClick={() => { setBulkError(null); setBulk(action) }}>{t(`admin.errors.bulk.${action}`)}</Button>)}
    </SelectionBar>
    : <>
      <SearchInput value={qInput} onChange={(value) => { setQInput(value); resetPage() }} label={t("admin.errors.filter.search")} />
      <FilterBar defs={defs} bag={bag} onChange={setBag} pinned={pinned} onPinned={setPinned} />
      <ResetFilters active={filtered} onReset={resetFilters} />
      <span className="ml-auto flex items-center gap-3" data-stream-mode={mode}>
        {newCount > 0 && <Button type="button" variant="outline" onClick={showNew}>{tPlural("admin.errors.newGroups", newCount)}</Button>}
        <ColumnsMenu cols={cols} allKeys={COLUMNS} identity="title" label={(column) => t(`admin.errors.col.${column}`)} onChange={(next) => updateView({ cols: next })} onReset={resetView} resettable={viewChanged} />
      </span>
      {refInvalid && <p role="alert" className="w-full text-xs text-destructive">{t("admin.errors.filter.refInvalid")}</p>}
    </>

  return (
    <div className="ib-index">
      <TableWrap fill scrollRef={box} label={t("admin.errors.table")} rows={10} className="min-h-0" toolbar={toolbar}
        footer={<TablePagination page={page} pageSize={pageSize} total={data?.page.total ?? 0} unknown={!data || !!failed} busy={refreshing} onPage={setPage} onPageSize={(size) => setUrl({ size: String(size), page: "1" })} />}>
        <table aria-label={t("admin.errors.table")} aria-busy={refreshing} className={`ib-table ib-table--cards ib-table--rows ib-table--fixed${canWrite ? " ib-table--selectable" : ""}`} style={{ width: cols.reduce((sum, column) => sum + drawn(column), canWrite ? 44 : 0), minWidth: "100%" }}>
          <colgroup>{canWrite && <col style={{ width: 44 }} />}{cols.map((column) => <col key={column} style={{ width: drawn(column) }} />)}</colgroup>
          <thead>
            <tr>
              {canWrite && <th scope="col" className="w-10"><Checkbox aria-label={t("ui.table.selectAll")} checked={allSelected} disabled={allIds.length === 0} onChange={() => setSelected(allSelected ? new Set() : new Set(allIds))} /></th>}
              {cols.map((column) => <SortTh key={column} label={t(`admin.errors.col.${column}`)} field={column} activeField={sortField} direction={sortDir} onSort={sort} />)}
            </tr>
          </thead>
          {state ? <TableState colSpan={cols.length + (canWrite ? 1 : 0)} kind={state}
            message={state === "error" ? t("admin.errors.loadError") : t(filtered ? "admin.errors.emptyFiltered" : "admin.errors.empty")}
            picture={filtered ? "search" : "table"} onReset={filtered ? resetFilters : undefined} error={failed?.cause} onRetry={resync} /> : (
            <tbody>
              {rows.map((group) => (
                <tr key={group.ID} aria-selected={selected.has(group.ID) || undefined}>
                  {canWrite && <td className="ib-table__select"><Checkbox aria-label={t("ui.table.selectRow", { name: group.Title })} checked={selected.has(group.ID)} onChange={() => toggleOne(group.ID)} /></td>}
                  {cols.map((column) => <td key={column} className={column === "title" ? "ib-table__primary" : column === "lastSeen" || column === "firstSeen" ? "ib-table__dim" : undefined} data-label={column === "title" ? undefined : t(`admin.errors.col.${column}`)} data-phone={column === "title" ? "main" : column === "status" ? "end" : undefined}>{cell(group, column)}</td>)}
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </TableWrap>
      <ConfirmDialog open={bulk !== null} onCancel={() => { if (!bulkBusy) setBulk(null) }} tone={bulk === "ignore" ? "danger" : "default"} busy={bulkBusy} busyLabel={t("busy.applying")} error={bulkError}
        title={bulk ? tPlural(`admin.errors.bulk.${bulk}.title`, selected.size) : ""} description={bulk ? t(`admin.errors.bulk.${bulk}.body`) : undefined}
        confirmLabel={bulk ? t(`admin.errors.bulk.${bulk}.confirm`) : ""} onConfirm={() => void runBulk()} />
    </div>
  )
}
