"use client"
// The state of an index page (docs/specs/UI-TABLES.md): search, filters (the address, f.<key>), sort, page and size
// (the address, saved with the view), the saved view (columns, widths), the rows of the current request and the selection.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { hasCached, useCachedState } from "@host/lib/pageCache"
import { onServiceRestored } from "@host/lib/serviceStatus"
import { useUrlState } from "@host/lib/useUrlState"
import { useCursorTrail } from "./useCursorTrail"
import { columnWidth, normalizeCols, sameCols } from "./columns"
import { activeCount, bagFromUrl, serializeCond, urlKey, type FilterBag, type FilterDef } from "./filters"
import { useTableView } from "./view"

export type ColumnDef<Row> = {
  key: string
  label: string
  /** The API's sortBy value; none = not sortable. */
  sort?: string
  width: number
  /** The first click sorts descending (dates, counts). */
  firstDesc?: boolean
  /** On a phone a row is its main field with its state beside it, then the other values in grey without labels.
   *  main: stands first instead of the identity column; end: beside it (a column named status or state does by
   *  itself); sub: a line of its own under them (the link of the record); line: stays in the grey line although so
   *  named; hide: not shown. A row is at most three lines: the grey one takes its first two values, and a date in it
   *  is always said with its column name. */
  phone?: "main" | "end" | "sub" | "line" | "hide"
  /** The least width the column is narrowed to when the table is tight: what its header and values need whole. */
  floor?: number
  /** How the value reads in the grey line of a phone row, where there is no column name ("250 points"); null = not
   *  shown. Without it a bare number gets its column name in front. */
  short?: (row: Row) => string | null
  /** A flexible column of a table sized by content (the name, a person, a long text): it takes the free room and is cut
   *  with «…»; the number is the least it is narrowed to. One such column switches the whole table to content sizing. */
  grow?: number
  /** Given up when the table is still too wide, the lowest first; it stays in «Columns». */
  drop?: number
  /** Stays beside the open details of a row. A table that marks none keeps its state and its last column. */
  beside?: boolean
  /** Dim text (secondary data). */
  dim?: boolean
  /** The «?» beside the column name: what is counted. */
  help?: React.ReactNode
  cell: (row: Row) => React.ReactNode
  /** The cell as plain text, for the export. */
  text?: (row: Row) => string
}
/** `cursor` is there for a journal read by cursors: where the page starts, null for the first one. */
export type ListQuery = { search: string; bag: FilterBag; page: number; pageSize: number; sortBy: string; sortDir: "asc" | "desc"; cursor?: string | null }
export type ListPage<Row> = { Items?: Row[] | null; Total?: number | null; NextCursor?: string | null }

/** The address names of one table: a second table of a page reads and writes its own. */
function prefixed<V>(prefix: string, values: Record<string, V>): Record<string, V> {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [prefix + key, value]))
}

export function useIndexList<Row>({ table, scope = "", urlPrefix = "", hidden, columns, identity, defs, defaultSort, fetch, rowId, selectable = () => true, selectLimit = 200, defaultBag, cursor }: {
  table: string
  /** A table that shares its page with another one names its search, filters, sort and page in the address with this
   *  in front («signals.q»). The first table of a page has none, so kept addresses still work. */
  urlPrefix?: string
  /** The object the rows belong to, for a table on an object's page. */
  scope?: string
  columns: readonly { key: string; width: number }[]
  /** Columns off until the person switches them on; a constant of the page. */
  hidden?: readonly string[]
  identity: string
  defs: readonly FilterDef[]
  defaultSort: { key: string; dir: "asc" | "desc" }
  /** The filters the page opens with. They are not a search of the person: an empty table under them alone is an empty
   *  section, and "reset" returns to them. */
  defaultBag?: FilterBag
  fetch: (query: ListQuery) => Promise<ListPage<Row>>
  rowId: (row: Row) => string
  selectable?: (row: Row) => boolean
  /** "Select all matching the filter" reads other pages only up to this many rows. */
  selectLimit?: number
  /** A journal that grows while it is read: «Back / Next» by cursors, so the page being read does not move. A function
   *  where the server pages by cursors in some orders only. */
  cursor?: boolean | ((sortBy: string, sortDir: "asc" | "desc") => boolean)
}) {
  const allKeys = useMemo(() => columns.map((c) => c.key), [columns])
  const defaultCols = useMemo(() => hidden ? allKeys.filter((key) => !hidden.includes(key)) : allKeys, [allKeys, hidden])
  const { view, cols, update, reset, changed, serverView } = useTableView({ table, allKeys, identity, defaultCols })
  const filterDefaults = Object.fromEntries(defs.map((def) => [urlKey(def.key), ""]))
  const [address, setAddress] = useUrlState(prefixed(urlPrefix, { q: "", page: "1", at: "", size: view.size ?? "50", sort: view.sort ?? defaultSort.key, dir: view.dir ?? defaultSort.dir, ...filterDefaults }))
  const query = Object.fromEntries(Object.entries(address).map(([key, value]) => [key.slice(urlPrefix.length), value])) as Record<string, string>
  const setQuery = useCallback((patch: Record<string, string>) => setAddress(prefixed(urlPrefix, patch)), [setAddress, urlPrefix])

  // The saved view arrives after the address was read: its sort and page size apply unless the address names its own.
  useEffect(() => {
    if (!serverView) return
    const own = new URLSearchParams(window.location.search)
    const patch: Record<string, string> = {}
    if (serverView.sort && !own.has(`${urlPrefix}sort`) && !own.has(`${urlPrefix}dir`)) { patch.sort = serverView.sort; patch.dir = serverView.dir ?? "asc" }
    if (serverView.size && !own.has(`${urlPrefix}size`)) patch.size = serverView.size
    if (Object.keys(patch).length > 0) setQuery(patch)
  }, [serverView, setQuery, urlPrefix])

  const bag = bagFromUrl(query, defs)
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Number(query.size) || 50
  const sortBy = query.sort
  const sortDir: "asc" | "desc" = query.dir === "asc" ? "asc" : "desc"
  const debounced = query.q
  const [search, setSearch] = useState(query.q)

  const byCursor = typeof cursor === "function" ? cursor(sortBy, sortDir) : !!cursor
  const request: ListQuery = { search: debounced, bag, page, pageSize, sortBy, sortDir, ...(byCursor ? { cursor: query.at || null } : {}) }
  const viewKey = `${table}${scope && `:${scope}`}:${JSON.stringify([debounced, bag, pageSize, sortBy, sortDir])}`
  const requestKey = JSON.stringify(request)
  // The same request opened again shows its rows at once and refreshes them quietly. A request not read before
  // keeps the previous rows under the loading state, as a change of filters always did.
  const cacheKey = `table:${table}${scope && `:${scope}`}:${requestKey}`
  const [{ rows, total: counted, next }, setKept] = useCachedState<{ rows: Row[]; total: number | null; next: string | null }>(cacheKey, { rows: [], total: null, next: null }, true)
  const [loading, setLoading] = useState(() => !hasCached(cacheKey))
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [gathering, setGathering] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState<Record<string, number>>({})
  const fetchRef = useRef(fetch)
  useEffect(() => { fetchRef.current = fetch })

  // The request that failed last. Read again by itself (a period, a signal, an action elsewhere), it keeps its error on
  // screen until the answer comes: otherwise a server that hangs turns the table into an endless loader.
  const failed = useRef<string | null>(null)

  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active && failed.current !== requestKey) { setLoading(!hasCached(cacheKey)); setError(null) } })
    fetchRef.current(JSON.parse(requestKey) as ListQuery)
      .then((d) => {
        if (!active) return
        const sent = JSON.parse(requestKey) as ListQuery
        const byCursorNow = sent.cursor !== undefined
        setKept({ rows: d.Items ?? [], total: d.Total ?? (byCursorNow ? null : 0), next: d.NextCursor ?? null })
        failed.current = null
        setError(null)
      })
      .catch((cause) => { if (active) { failed.current = requestKey; setError({ cause }) } })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [requestKey, reloadKey, cacheKey, setKept])

  // After a real outage the rows are read again, quietly: a table that failed keeps its error until they come. One
  // failed call that the probe then answered is no outage: reading again on it would put a server that only hangs
  // back to the loader, round and round.
  useEffect(() => onServiceRestored((wasDown) => { if (wasDown) setReloadKey((k) => k + 1) }), [])

  // Debounce the search box into the address; an unchanged query must not reset the page the person moved to.
  useEffect(() => {
    const next = search.trim()
    if (next === debounced) return
    const id = setTimeout(() => { setSelected(new Set()); setQuery({ q: next, page: "1", at: "" }) }, 300)
    return () => clearTimeout(id)
  }, [search, debounced, setQuery])

  // Any change of the view starts a new selection: the chosen rows would no longer be the rows on screen.
  const change = (patch: Record<string, string>) => {
    setSelected(new Set())
    setQuery(patch)
    if ("size" in patch) update({ size: patch.size })
  }
  const setBag = (next: FilterBag) => change({ page: "1", at: "", ...Object.fromEntries(defs.map((def) => [urlKey(def.key), serializeCond(next[def.key])])) })
  const resetFilters = () => { setSearch(""); setBag(defaultBag ?? {}); setQuery({ q: "" }) }
  const trail = useCursorTrail({
    viewKey, on: byCursor, page, at: query.at, next, total: byCursor ? counted : null,
    step: async (start, at) => {
      const answer = await fetchRef.current({ ...request, page: at, cursor: start })
      return { next: answer.NextCursor ?? null, total: answer.Total }
    },
    go: (to, start) => change({ page: String(to), at: start }),
  })
  const total = byCursor ? trail.total : counted ?? 0
  const goToPage = (to: number) => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
    if (byCursor) trail.goToPage(to)
    else change({ page: String(to) })
  }
  const sort = (field: string, firstDesc = false) => {
    const nextDir = field === sortBy ? (sortDir === "asc" ? "desc" : "asc") : firstDesc ? "desc" : "asc"
    update({ sort: field, dir: nextDir })
    change({ sort: field, dir: nextDir, page: "1", at: "" })
  }

  const selectableIds = rows.filter(selectable).map(rowId)
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id))
  const toggle = (id: string) => setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(selectableIds))
  const canSelectAll = total !== null && selected.size < total && total <= selectLimit
  async function selectAllMatching(onError: (cause: unknown) => void) {
    setGathering(true)
    try {
      const ids = new Set<string>()
      let at = 1
      for await (const items of pagesOf()) {
        for (const row of items) if (selectable(row)) ids.add(rowId(row))
        if (ids.size >= (total ?? 0) || (at += 1) > Math.ceil(selectLimit / 100)) break
      }
      setSelected(ids)
    } catch (cause) { onError(cause) } finally { setGathering(false) }
  }

  /** The rows of the current search and filters, a hundred at a time, in the current order. */
  async function* pagesOf(): AsyncGenerator<Row[]> {
    let start: string | null = null
    for (let at = 1; ; at += 1) {
      const answer: ListPage<Row> = await fetchRef.current({ ...request, page: at, pageSize: 100, ...(byCursor ? { cursor: start } : {}) })
      const items = answer.Items ?? []
      yield items
      start = answer.NextCursor ?? null
      if (byCursor ? !start : items.length < 100) return
    }
  }

  /** Every row of the current search and filters. */
  async function allRows(): Promise<Row[]> {
    const all = new Map<string, Row>()
    for await (const items of pagesOf()) for (const row of items) all.set(rowId(row), row)
    return [...all.values()]
  }

  const byKey = new Map(columns.map((c) => [c.key, c]))
  const widthOf = (key: string) => live[key] ?? columnWidth(byKey.get(key)?.width, view.widths?.[key])
  return {
    request, bag, setBag, search, setSearch, filtered: query.q !== "" || (activeCount(bag) > 0 && !defs.every((def) => serializeCond(bag[def.key]) === serializeCond(defaultBag?.[def.key]))), resetFilters,
    page, pageSize, sortBy, sortDir, sort, goToPage, setPageSize: (size: number) => change({ size: String(size), page: "1", at: "" }),
    cursor: byCursor ? { hasNext: !!next } : undefined,
    rows, total, loading, error, patch: (id: string, part: Partial<Row>) => setKept((kept) => ({ ...kept, rows: kept.rows.map((row) => (rowId(row) === id ? { ...row, ...part } : row)) })), retry: () => { failed.current = null; setError(null); setLoading(true); setReloadKey((k) => k + 1) }, reload: () => setReloadKey((k) => k + 1),
    customCols: !sameCols(cols, normalizeCols(defaultCols, allKeys, identity)),
    view, cols, update, resetView: reset, viewChanged: changed, allKeys, widthOf, setLive, scrollRef,
    selected, setSelected, toggle, toggleAll, allSelected, selectableIds, canSelectAll, gathering, selectAllMatching, allRows,
  }
}
export type IndexList<Row> = ReturnType<typeof useIndexList<Row>>
