"use client"

import { DetailsSplit } from "../page/Details"
import { useT } from "@host/i18n/useT"
import { cn } from "@host/utils/cn"
import { isValidElement, useRef, type ReactNode, type CSSProperties } from "react"
import type { MouseEvent } from "react"
import { SortTh, TableState, TableWrap, Th, TimeText } from "@ui/table/DsTable"
import { useFittedWidths } from "@ui/table/useFittedWidths"
import { useAutoDrop } from "@ui/table/useAutoDrop"
import { Checkbox } from "@host/components/ui/checkbox"
import { SearchInput } from "@ui/table/search-input"
import { PageHeader } from "@host/components/ui/page-header"
import { PageMenu, type PageMenuItem } from "@host/components/ui/page-menu"
import { TablePagination } from "@ui/table/table-pagination"
import { saveCsv } from "@host/lib/csv"
import { ColumnsMenu } from "./ColumnsMenu"
import { FilterBar, type FacetSource } from "./FilterBar"
import { ResetFilters } from "./ResetFilters"
import { ResizeHandle } from "./ResizeHandle"
import { SelectionBar } from "./SelectionBar"
import type { EmptyKind } from "@ui/state-pictures/StatePicture"
import type { FilterDef } from "./filters"
import { columnWidth } from "./columns"
import type { ColumnDef, IndexList } from "./useIndexList"

export { TimeText }

// How many values the grey line of a phone row takes.
const PHONE_LINE = 2

// The text of a cell that is only a date: in a phone row it needs its column name.
function bareDate(content: ReactNode): ReactNode | undefined {
  return isValidElement<{ children?: ReactNode }>(content) && content.type === TimeText ? content.props.children : undefined
}

// A cell that is only a number says nothing in a phone row, where no column name stands over it.
const NUMBER = /^\d+(?:[\s\u00a0]\d{3})*(?:[.,]\d+)?\s?%?$|^\d+\s?\/\s?\d+$/
function bareNumber(content: ReactNode): string | undefined {
  const inner = isValidElement<{ children?: ReactNode }>(content) ? content.props.children : content
  return typeof inner === "number" || (typeof inner === "string" && NUMBER.test(inner)) ? String(inner) : undefined
}
const SELECT_W = 44

// What acts by itself in a row keeps its click; a text being selected is not a click.
export function opensRow(event: MouseEvent<HTMLElement>): boolean {
  const target = event.target as Element
  return event.currentTarget.contains(target) && !target.closest("a,button,input,select,textarea,label,[role=switch],[role=checkbox],[role=menu]") && !window.getSelection()?.toString()
}

/**
 * The index table of docs/specs/UI-TABLES.md: header with the found count, toolbar (search, composable filters, columns
 * menu) that the selection bar replaces, one scroll container with pinned select and identity columns, sticky header,
 * resizable columns, pagination. The page gives the columns, the filter fields, the row actions and the bulk actions.
 */
export function IndexTable<Row>({ list, columns, identity, title, rowId, rowLabel, defs, facets, searchLabel, emptyLabel, emptyInitialLabel, errorLabel, actions, rowActions, actionsWidth: ownWidth, actionsLabel, selectable, bulk, selectAllError, pinnedKey = "ib-table__pin", exportName, bare, picture = "table", help, menuItems, toolbarEnd, emptyAction, ownCards, keepTable, details, onRowClick, current, underHead }: {
  list: IndexList<Row>
  columns: readonly ColumnDef<Row>[]
  identity: string
  title: string
  rowId: (row: Row) => string
  rowLabel: (row: Row) => string
  defs: readonly FilterDef[]
  facets?: FacetSource
  /** None = the server cannot search this list: no search box. */
  searchLabel?: string
  emptyLabel: string
  emptyInitialLabel: string
  errorLabel: string
  /** Buttons at the right of the title (create, invite). */
  actions?: ReactNode
  rowActions?: (row: Row) => ReactNode
  actionsWidth?: number
  actionsLabel: string
  /** Whether a row can be selected (the viewer, rows the action must not touch). */
  selectable?: (row: Row) => boolean
  /** The page's bulk actions; no bulk actions = no select column. */
  bulk?: ReactNode
  selectAllError?: (cause: unknown) => void
  pinnedKey?: string
  /** File name of the export (without the extension): the shown columns of every row found. None = no export. */
  exportName?: string
  /** Inside a tab of an object page: no title of its own. */
  bare?: boolean
  /** Stands between the page head and the table: the slices of the page. */
  underHead?: ReactNode
  picture?: EmptyKind
  /** What the page is for, behind "?" of its title. */
  help?: string
  /** Rare actions of the whole page, in its "⋯" above the export. */
  menuItems?: readonly (PageMenuItem | false)[]
  /** The page draws its phone rows itself. */
  ownCards?: boolean
  /** A grid whose values are compared down the columns: on a phone it stays a table and scrolls sideways. */
  keepTable?: boolean
  /** After the columns menu: the page's action, where the page has no title line of its own. */
  toolbarEnd?: ReactNode
  // The details of the chosen row beside the table (null: nothing chosen); see page/Details.
  details?: ReactNode
  // A click anywhere in a row (not on its own controls) opens it.
  onRowClick?: (row: Row) => void
  /** The id of the row whose details are open: the row stays marked. */
  current?: string | null
  /** Under the picture of a section with nothing in it yet; not shown when a search or filters found nothing. */
  emptyAction?: ReactNode
}) {
  const t = useT()
  const hasSelect = bulk !== undefined
  const byKey = new Map(columns.map((c) => [c.key, c]))
  // Beside the details of a row the table stays a table (16.23): it keeps who, the state and the date; the rest is in the block.
  const marked = columns.some((c) => c.beside)
  const chosen = details ? list.cols.filter((key, index) => key === identity || (marked ? byKey.get(key)?.beside : key === "status" || key === "state" || index === list.cols.length - 1)) : list.cols
  // A table that marks a flexible column is sized by its content, until the person drags a width of their own.
  // Beside the details of a row the table is narrow: there the widths stay fixed.
  const sized = !details && columns.some((c) => c.grow) && chosen.every((key) => list.widthOf(key) === columnWidth(byKey.get(key)?.width, undefined))
  const tableRef = useRef<HTMLTableElement>(null)
  // Columns given up for room stay in «Columns»; a person's own set of columns is never cut.
  const order = sized && !list.customCols ? chosen.filter((key) => byKey.get(key)?.drop).sort((a, b) => byKey.get(a)!.drop! - byKey.get(b)!.drop!) : []
  const dropped = useAutoDrop(list.scrollRef, tableRef, order, list.rows)
  const cols = chosen.filter((key) => !dropped.has(key))
  const grows = cols.filter((key) => byKey.get(key)?.grow).length
  const actionsWidth = ownWidth ?? 120
  const fixed = (hasSelect ? SELECT_W : 0) + (rowActions ? actionsWidth : 0)
  const widthOf = useFittedWidths(list.scrollRef, cols, { widthOf: list.widthOf, floorOf: key => byKey.get(key)?.floor, identity, fixed, saved: list.view.widths })
  const tableWidth = fixed + cols.reduce((sum, key) => sum + widthOf(key), 0)
  const colCount = cols.length + (hasSelect ? 1 : 0) + (rowActions ? 1 : 0)
  const firstLoad = list.loading && list.rows.length === 0
  const stateKind = list.error ? "error" : firstLoad ? "loading" : list.rows.length === 0 ? "empty" : null
  const canSelect = selectable ?? (() => true)
  const ownMain = cols.some((key) => byKey.get(key)?.phone === "main")
  const phonePlace = (col: ColumnDef<Row>, content: ReactNode) =>
    content === "—" || content === "−" || content === null || col.phone === "hide" ? "hide"
      : col.phone === "line" ? undefined
        : col.phone ?? (col.key === identity && !ownMain ? "main" : col.key === "status" || col.key === "state" ? "end" : undefined)
  const count = list.selected.size

  async function exportRows() {
    const shown = chosen.map((key) => byKey.get(key)!).filter((col) => col.text)
    const rows = await list.allRows()
    saveCsv([shown.map((col) => col.label), ...rows.map((row) => shown.map((col) => col.text!(row)))], `${exportName}.csv`)
  }

  const toolbar = hasSelect && count > 0
    ? <SelectionBar count={count} onClear={() => list.setSelected(new Set())} selectAll={list.canSelectAll && list.total !== null ? { total: list.total, busy: list.gathering, onSelect: () => void list.selectAllMatching(selectAllError ?? (() => undefined)) } : undefined}>{bulk}</SelectionBar>
    : <>
      {searchLabel !== undefined && <SearchInput value={list.search} onChange={list.setSearch} label={searchLabel} />}
      {defs.length > 0 && <FilterBar defs={defs} bag={list.bag} onChange={list.setBag} pinned={list.view.pinned ?? []} onPinned={(pinned) => list.update({ pinned })} facets={facets} />}
      {/* over an empty result the button stands in the middle: once */}
      <ResetFilters active={list.filtered && stateKind !== "empty"} onReset={list.resetFilters} />
      <span className="ml-auto">
        <ColumnsMenu cols={cols} allKeys={list.allKeys} identity={identity} label={(key) => byKey.get(key)?.label ?? key} onChange={(next) => list.update({ cols: next })} onReset={list.resetView} resettable={list.viewChanged} />
      </span>
      {toolbarEnd}
    </>

  const table = <TableWrap fill scrollRef={list.scrollRef} label={title} rows={8} className="min-h-0" toolbar={toolbar}
    footer={<TablePagination page={list.page} pageSize={list.pageSize} total={list.total} cursor={list.cursor} busy={list.loading} unknown={!!list.error || firstLoad} onPage={list.goToPage} onPageSize={list.setPageSize} />}>
    <table ref={tableRef} aria-busy={list.loading} style={{ width: sized ? "100%" : tableWidth, minWidth: "100%", ...(rowActions && ownWidth && { "--ib-actions-w": `${ownWidth}px` }) } as CSSProperties}
      className={`ib-table${keepTable || details ? "" : ` ib-table--cards${ownCards ? "" : " ib-table--rows"}`} ${sized ? " ib-table--content" : " ib-table--fixed"}${hasSelect ? " ib-table--selectable" : ""}${list.loading && !firstLoad ? " is-refreshing" : ""}`} aria-label={title}>
      <colgroup>
        {hasSelect && <col style={{ width: SELECT_W }} />}
        {cols.map((key) => <col key={key} style={{ width: !sized ? widthOf(key) : byKey.get(key)?.grow ? `${Math.floor(100 / grows)}%` : undefined }} />)}
        {rowActions && <col style={{ width: actionsWidth }} />}
      </colgroup>
      <thead>
        <tr>
          {hasSelect && <th scope="col" className="ib-table__select">
            <Checkbox aria-label={t("ui.table.selectAll")} checked={list.allSelected} disabled={list.selectableIds.length === 0}
              ref={(node) => { if (node) node.indeterminate = count > 0 && !list.allSelected }} onChange={list.toggleAll} />
          </th>}
          {cols.map((key) => {
            const col = byKey.get(key)!
            const resize = <ResizeHandle width={list.widthOf(key)} label={col.label} onLive={(w) => list.setLive((current) => ({ ...current, [key]: w }))}
              onCommit={(w) => { list.setLive((current) => { const next = { ...current }; delete next[key]; return next }); list.update({ widths: { ...list.view.widths, [key]: w } }) }} />
            // The least a flexible column is narrowed to.
            const least = sized && col.grow ? <span aria-hidden className="ib-table__least" style={{ width: col.grow }} /> : null
            return col.sort
              ? <SortTh key={key} className={key === identity ? pinnedKey : undefined} label={col.label} field={col.sort} activeField={list.sortBy} direction={list.sortDir} onSort={(field) => list.sort(field, !!col.firstDesc)}>{col.help}{resize}{least}</SortTh>
              : <Th key={key} className={key === identity ? pinnedKey : undefined}>{col.label}{col.help}{resize}{least}</Th>
          })}
          {rowActions && <Th className="ib-table__actions"><span className="sr-only">{actionsLabel}</span></Th>}
        </tr>
      </thead>
      {stateKind ? (
        <TableState colSpan={colCount} kind={stateKind} message={list.error ? errorLabel : list.filtered ? emptyLabel : emptyInitialLabel} picture={list.filtered ? "search" : picture} onReset={list.filtered ? list.resetFilters : undefined} action={emptyAction} error={list.error?.cause} onRetry={list.retry} />
      ) : (
        <tbody className={list.loading ? "pointer-events-none" : undefined}>
          {list.rows.map((row) => {
            const id = rowId(row)
            let inLine = 0
            return <tr key={id} aria-selected={list.selected.has(id) || id === current || undefined} className={onRowClick ? "cursor-pointer" : undefined} onClick={onRowClick && ((event) => { if (opensRow(event)) onRowClick(row) })}>
              {hasSelect && <td className="ib-table__select">
                <Checkbox aria-label={t("ui.table.selectRow", { name: rowLabel(row) })} checked={list.selected.has(id)} disabled={!canSelect(row)} onChange={() => list.toggle(id)} />
              </td>}
              {cols.map((key) => {
                const col = byKey.get(key)!
                const content = col.cell(row)
                const place = phonePlace(col, content)
                const bare = bareNumber(content) ?? (typeof bareDate(content) === "string" ? bareDate(content) as string : undefined)
                // The value beside the name may have short words of its own ("250 points").
                const short = (place === undefined || place === "end" || (place === "sub" && col.short)) && key !== identity ? (col.short ? col.short(row) : place === "end" || bare === undefined ? undefined : t("ui.table.labelValue", { label: col.label, value: bare })) : undefined
                const hidden = short === null || short === "" || (place === undefined && key !== identity && ++inLine > PHONE_LINE)
                // A flexible cell is cut with «…»; its whole text is the tip.
                const flex = sized && col.grow ? { className: "ib-table__grow", tip: col.text?.(row) || undefined } : null
                return key === identity
                  ? <td key={key} className={cn("ib-table__primary", pinnedKey, flex?.className)} data-phone={place} data-overflow-tip={flex?.tip}>{content}</td>
                  : <td key={key} className={cn(col.dim && "ib-table__dim", flex?.className) || undefined} data-label={col.label} data-phone={hidden ? "hide" : place} data-short={(!hidden && short) || undefined} data-overflow-tip={flex?.tip}>{content}</td>
              })}
              {rowActions && <td className="ib-table__actions">{rowActions(row)}</td>}
            </tr>
          })}
        </tbody>
      )}
    </table>
  </TableWrap>

  return <>
    {!bare && <PageHeader title={title} help={help} onTitleLine="always" actions={(actions || exportName || menuItems) && <>{(exportName || menuItems) && <PageMenu onExport={exportName ? exportRows : undefined} disabled={list.total === 0} items={menuItems} />}{actions}</>} />}
    {underHead}
    {details === undefined ? table : <DetailsSplit details={details}>{table}</DetailsSplit>}
  </>
}
