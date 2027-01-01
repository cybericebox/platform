"use client"

import { unglue } from "@ui/i18n/shortWords"
import { useT } from "@/i18n/useT"
import Link from "next/link"
import { Fragment, useMemo, useRef, useState, type ReactNode } from "react"
import { SortTh, TableState, TableWrap, Th } from "@ui/table/DsTable"
import type { EmptyKind } from "@ui/state-pictures/StatePicture"
import { SearchInput } from "@ui/table/search-input"
import { ColumnsMenu } from "@ui/table/ColumnsMenu"
import { FilterBar } from "@ui/table/FilterBar"
import { ResetFilters } from "@ui/table/ResetFilters"
import type { FilterBag, FilterDef } from "@ui/table/filters"
import { matchChoice, matchNumber } from "@ui/table/localList"
import { useTableView } from "@ui/table/view"
import { useAutoDrop } from "@ui/table/useAutoDrop"
import { ShowAllFoot } from "./ShowAllFoot"

export type Column<Row> = {
  key: string
  header: string
  cell: (row: Row) => ReactNode
  /** Makes the header sortable; returns the comparable value of a row. */
  sortValue?: (row: Row) => string | number | null | undefined
  /** The values a row can be filtered by in this column (a tag, a level): the filter offers the ones the rows have. */
  filterValues?: (row: Row) => { value: string; label: string }[]
  // Numbers keep aligned digits; every cell stays left-aligned like its header.
  numeric?: boolean
  className?: string
  /** The name of a table sized by content: it takes the free room and is cut with «…», down to this many pixels. */
  grow?: number
  /** Given up when a table sized by content is still too wide, the lowest first; it stays in «Колонки». */
  drop?: number
  /** Not shown until chosen in «Колонки»: the default set of a table fits its frame at 1440. */
  optional?: boolean
}

/**
 * Table of a section (DS ib-table): typed columns, sortable headers (client-side, or controlled with
 * `sort` / `onSort`), optional whole-row link. The header stays in every state; loading (crest), error
 * (LoadError) and empty (EmptyState) are one centred body cell, and the block keeps `minHeight`, so it
 * does not jump. Wide tables scroll inside a focusable region. The frame is the one of every table: search, filters and
 * the columns menu on top, the count or the pages at the bottom.
 *
 * A list that grows with the data is a full table: give it `search` (or its own toolbar and footer). Without them it is a
 * summary of a few fixed rows (a channel, a role): no tools, no count, no empty room, set into the card of its block.
 */
export function DataTable<Row>({ columns: all, rows: given, rowKey, rowHref, loading = false, error, onRetry, emptyMessage, errorMessage, emptyPicture, onReset, emptyAction, minHeight = 320, ariaLabel, defaultSort, sort, onSort, renderDetail, search, toolbar, footer, limit, fill, rowActions, actionsLabel, cards = true, even = false, columnFilters = true }: {
  columns: Column<Row>[]
  rows: Row[] | undefined
  rowKey: (row: Row) => string
  rowHref?: (row: Row) => string | undefined
  loading?: boolean
  error?: unknown
  onRetry?: () => void
  emptyMessage?: string
  errorMessage?: string
  /** "search" when a search or filter found nothing; the table picture otherwise. */
  emptyPicture?: EmptyKind
  onReset?: () => void
  /** Offered in a section with nothing in it yet: the way to add the first. */
  emptyAction?: ReactNode
  minHeight?: number
  ariaLabel: string
  defaultSort?: { field: string; direction: "asc" | "desc" }
  sort?: { field: string; direction: "asc" | "desc" }
  onSort?: (field: string) => void
  /** A search over the rows in hand: the name of the field and the text of a row it looks in. */
  search?: { label: string; text: (row: Row) => string }
  /** The buttons of a row, in a last column of their own that the columns menu does not list. */
  rowActions?: (row: Row) => ReactNode
  actionsLabel?: string
  /** On a phone every row is a card (the default): the first column is its name, the others are told with their column. */
  cards?: boolean
  /** The same column widths in tables one under another: the name takes what the equal others leave and wraps to two lines. */
  even?: boolean
  /** False: the caller filters on the server with its own filters in `toolbar`. */
  columnFilters?: boolean
  /** Takes the height of the page or the tab it stands in; the rows scroll inside. */
  fill?: boolean
  /** Search and filters, the top row inside the frame. */
  toolbar?: ReactNode
  /** The bottom row inside the frame. */
  footer?: ReactNode
  /** A long list opens with this many rows; «Show all» adds the rest under them. */
  limit?: number
  /** A full-width row under a row (an opened detail); null renders nothing. */
  renderDetail?: (row: Row) => ReactNode
}) {
  const t = useT()
  const sized = all.some((column) => column.grow)
  const signature = all.map((column) => column.key).join(".")
  const allKeys = useMemo(() => signature.split("."), [signature])
  const { cols, update, reset, changed } = useTableView({ table: `data.${signature}`, allKeys, identity: allKeys[0], defaultCols: all.filter((column) => !column.optional).map((column) => column.key), remote: false })
  const chosen = cols.map((key) => all.find((column) => column.key === key)!)
  const box = useRef<HTMLDivElement>(null)
  const drawn = useRef<HTMLTableElement>(null)
  // A person's own set of columns is never cut.
  const order = sized && !changed ? chosen.filter((column) => column.drop).sort((a, b) => a.drop! - b.drop!).map((column) => column.key) : []
  const gone = useAutoDrop(box, drawn, order, given)
  const columns = chosen.filter((column) => !gone.has(column.key))
  // A table of two or three columns has nothing to choose from.
  const [find, setFind] = useState("")
  const needle = search ? find.trim().toLocaleLowerCase() : ""
  const full = !!(search || toolbar || footer)
  // The filters of a full table come from its columns: the values the rows have, and more or less than for a number.
  const [bag, setBag] = useState<FilterBag>({})
  const [pinned, setPinned] = useState<string[]>([])
  const defs: FilterDef[] = !search || !columnFilters ? [] : all.flatMap((column): FilterDef[] => {
    if (column.filterValues) {
      const options = new Map((given ?? []).flatMap(column.filterValues).map((option) => [option.value, option.label]))
      return [{ key: column.key, label: column.header, type: "choice", ops: ["in", "not_in"], options: [...options].map(([value, label]) => ({ value, label })) }]
    }
    return column.numeric && column.sortValue ? [{ key: column.key, label: column.header, type: "number", ops: ["gt", "lt", "eq"] }] : []
  })
  const filtered = Object.keys(bag).length > 0
  const menu = full && all.length > 2 && <span className="ml-auto"><ColumnsMenu cols={columns.map((column) => column.key)} allKeys={allKeys} identity={allKeys[0]} label={(key) => all.find((column) => column.key === key)?.header ?? key} onChange={(next) => update({ cols: next })} onReset={reset} resettable={changed} /></span>
  const [own, setOwn] = useState(defaultSort ?? { field: "", direction: "asc" as const })
  const active = sort ?? own
  const failed = error !== undefined && error !== null && error !== false
  function toggle(field: string) {
    if (onSort) return onSort(field)
    setOwn((prev) => ({ field, direction: prev.field === field && prev.direction === "asc" ? "desc" : "asc" }))
  }
  const sorted = useMemo(() => {
    if (!given) return []
    const rows = given.filter((row) => (!needle || !search || unglue(search.text(row)).toLocaleLowerCase().includes(needle)) && Object.entries(bag).every(([key, cond]) => {
      const column = all.find((c) => c.key === key)
      return column?.filterValues ? matchChoice(column.filterValues(row).map((option) => option.value), cond) : matchNumber(Number(column?.sortValue?.(row) ?? 0), cond)
    }))
    const column = all.find((c) => c.key === active.field)
    if (!column?.sortValue || onSort) return rows
    const pick = column.sortValue
    const factor = active.direction === "asc" ? 1 : -1
    return [...rows].sort((a, b) => {
      const x = pick(a), y = pick(b)
      if (x == null && y == null) return 0
      if (x == null) return 1
      if (y == null) return -1
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * factor
    })
  }, [given, needle, bag, search, all, active.field, active.direction, onSort])

  const [whole, setWhole] = useState(false)
  const cut = !whole && limit !== undefined && sorted.length > limit
  const shown = cut ? sorted.slice(0, limit) : sorted

  const span = columns.length + (rowActions ? 1 : 0)
  const state = loading ? "loading" : failed ? "error" : sorted.length === 0 ? "empty" : "ready"
  return <TableWrap scrollRef={box} label={ariaLabel} fill={fill} rows={fill ? 8 : undefined} minHeight={!fill && (full || state !== "ready") ? minHeight : undefined} className={fill ? "min-h-0" : full ? undefined : "ib-table-inset"}
    toolbar={full ? <>{search && <SearchInput value={find} onChange={setFind} label={search.label} />}{defs.length > 0 && <FilterBar defs={defs} bag={bag} onChange={setBag} pinned={pinned} onPinned={setPinned} />}<ResetFilters active={filtered} onReset={() => setBag({})} />{toolbar}{menu}</> : undefined}
    footer={cut ? <ShowAllFoot total={sorted.length} onShowAll={() => setWhole(true)} /> : full ? footer ?? <span className="text-sm text-muted-foreground">{t("ui.table.totalCount", { total: sorted.length })}</span> : undefined}>
    <table ref={drawn} aria-label={ariaLabel} aria-busy={loading} className={`ib-table${cards ? " ib-table--cards analytics-cards" : ""}${even ? " table-fixed" : ""}${sized ? " ib-table--content" : ""}`}>
      {even && <colgroup>{columns.map((column, index) => <col key={column.key} style={index ? { width: "16%" } : undefined} />)}</colgroup>}
      <thead>
        <tr>{columns.map((column) => column.sortValue
          ? <SortTh key={column.key} label={column.header} field={column.key} activeField={active.field} direction={active.direction} onSort={toggle} num={column.numeric} className={column.grow ? "w-full" : undefined}>{column.grow && <span aria-hidden className="ib-table__least" style={{ width: column.grow }} />}</SortTh>
          : <Th key={column.key} num={column.numeric} className={column.grow ? "w-full" : undefined}>{column.header}{column.grow && <span aria-hidden className="ib-table__least" style={{ width: column.grow }} />}</Th>)}{rowActions && <Th className="ib-table__actions"><span className="sr-only">{actionsLabel}</span></Th>}</tr>
      </thead>
      {state !== "ready" && <TableState colSpan={span} kind={state}
        message={state === "error" ? errorMessage ?? t("admin.platformAnalytics.table.error") : needle || filtered ? t("ui.table.nothingFound") : emptyMessage ?? t("admin.platformAnalytics.table.empty")}
        picture={needle || filtered ? "search" : emptyPicture} onReset={state !== "empty" ? undefined : needle || filtered ? () => { setFind(""); setBag({}) } : onReset} action={state === "empty" && !needle && !filtered ? emptyAction : undefined} error={error} onRetry={onRetry} />}
      {state === "ready" && <tbody>
        {shown.map((row) => {
          const href = rowHref?.(row)
          const detail = renderDetail?.(row)
          return <Fragment key={rowKey(row)}>
            <tr className={href ? "relative" : undefined}>
              {columns.map((column, index) => <td key={column.key} data-label={cards && index > 0 ? column.header : undefined} className={`${column.numeric ? "ib-table__num" : ""} ${cards && index === 0 ? "ib-table__primary" : ""} ${even && index === 0 ? "!whitespace-normal break-words" : ""} ${column.grow ? "ib-table__grow" : ""} ${column.className ?? ""}`}>
                {href && index === 0
                  ? <Link href={href} className="after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-primary">{column.cell(row)}</Link>
                  : column.cell(row)}
              </td>)}
              {rowActions && <td className="ib-table__actions relative">{rowActions(row)}</td>}
            </tr>
            {detail && <tr><td colSpan={span} className="!h-auto !whitespace-normal !p-0">{detail}</td></tr>}
          </Fragment>
        })}
      </tbody>}
    </table>
  </TableWrap>
}
