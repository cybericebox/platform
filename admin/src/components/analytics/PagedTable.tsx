"use client"

import { useEffect, useState, type ReactNode } from "react"
import { AnalyticsBlock } from "./AnalyticsBlock"
import { ShowAllFoot } from "./ShowAllFoot"
import { DataTable, type Column } from "./DataTable"
import type { AnalyticsParams } from "@/api/platformAnalytics"
import { useAnalyticsResource } from "./useAnalyticsResource"
import { FilterBar } from "@ui/table/FilterBar"
import { ResetFilters } from "@ui/table/ResetFilters"
import { isComplete, type FilterBag, type FilterDef } from "@ui/table/filters"
import { SearchInput } from "@ui/table/search-input"
import { TablePagination } from "@ui/table/table-pagination"

const FIRST_ROWS = 10

/**
 * A table of an analytics section read page by page from `<section>/<table>` (page, pageSize, search, sortBy, sortDir,
 * the period of the page, plus `extra` filters): the whole list, not the newest N. The found total drives the paging.
 */
export function PagedTable<Row>({ section, path, extra, columns, rowKey, title, hint, subtitle, actions, ariaLabel, emptyMessage, notFoundMessage, errorMessage, searchLabel, defaultSort, period = true, filters = [], rowActions, actionsLabel, short = false }: {
  section: string
  path: string
  extra?: AnalyticsParams
  /** A function: the columns depend on what the rows carry. */
  columns: Column<Row>[] | ((rows: Row[] | undefined) => Column<Row>[])
  rowKey: (row: Row) => string
  title: string
  hint?: string
  subtitle?: string
  /** `params`: the filters, the search and the sorting of the screen, for the export. */
  actions?: (state: { loading: boolean; error: unknown; empty: boolean; params: AnalyticsParams }) => ReactNode
  /** Filters the server applies; the key of a filter is its parameter. */
  filters?: readonly FilterDef[]
  ariaLabel: string
  emptyMessage: string
  /** Shown when the search found nothing. */
  notFoundMessage: string
  errorMessage: string
  searchLabel: string
  defaultSort: { field: string; direction: "asc" | "desc" }
  /** False: the table does not follow the period of the page. */
  period?: boolean
  rowActions?: (row: Row) => ReactNode
  actionsLabel?: string
  /** Opens with the first ten rows; «Show all» turns it into the full paged list in place. */
  short?: boolean
}) {
  const [whole, setWhole] = useState(!short)
  const [search, setSearch] = useState("")
  const [query, setQuery] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(short ? 100 : 25)
  const [sort, setSort] = useState(defaultSort)
  // The search box reaches the server after a pause; a new search starts on the first page.
  useEffect(() => {
    const next = search.trim()
    if (next === query) return
    const id = setTimeout(() => { setQuery(next); setPage(1) }, 300)
    return () => clearTimeout(id)
  }, [search, query])
  const [bag, setBag] = useState<FilterBag>({})
  const [pinned, setPinned] = useState<string[]>([])
  const params = Object.fromEntries(Object.entries(bag).filter(([, cond]) => isComplete(cond)).map(([key, cond]) => [key, cond.v]))
  const change = (next: FilterBag) => { setBag(next); setPage(1) }
  const filtered = Object.keys(params).length > 0
  const { data, loading, error, reload } = useAnalyticsResource<{ Items: Row[]; Total: number }>(`${section}/${path}`, { ...extra, ...params, page, pageSize: whole ? pageSize : FIRST_ROWS, search: query, sortBy: sort.field, sortDir: sort.direction }, { period })
  const rows = data?.Items
  return <AnalyticsBlock title={title} hint={hint} subtitle={subtitle} actions={actions?.({ loading, error, empty: !rows?.length, params: { ...params, search: query, sortBy: sort.field, sortDir: sort.direction } })}>
    <DataTable rowActions={rowActions} actionsLabel={actionsLabel} columns={typeof columns === "function" ? columns(rows) : columns} rows={rows} rowKey={rowKey} loading={loading} error={error} onRetry={reload} ariaLabel={ariaLabel} emptyMessage={query || filtered ? notFoundMessage : emptyMessage} emptyPicture={query || filtered ? "search" : "table"} errorMessage={errorMessage}
      onReset={query || filtered ? () => { setSearch(""); change({}) } : undefined}
      toolbar={<><SearchInput value={search} onChange={setSearch} label={searchLabel} />{filters.length > 0 && <FilterBar defs={filters} bag={bag} onChange={change} pinned={pinned} onPinned={setPinned} />}<ResetFilters active={filtered} onReset={() => change({})} /></>}
      footer={!whole && (data?.Total ?? 0) > FIRST_ROWS
        ? <ShowAllFoot total={data!.Total} onShowAll={() => { setPage(1); setWhole(true) }} />
        : <TablePagination page={page} pageSize={pageSize} total={data?.Total ?? 0} unknown={!!error || !data} busy={loading} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); setWhole(true) }} />}
      sort={sort} onSort={(field) => { setSort((current) => ({ field, direction: current.field === field ? (current.direction === "asc" ? "desc" : "asc") : defaultSort.field === field ? defaultSort.direction : "asc" })); setPage(1) }} />
  </AnalyticsBlock>
}
