"use client"

import { useT } from "@/i18n/useT"
import Link from "next/link"
import { Fragment, useMemo, useState, type ReactNode } from "react"
import { SortTh, TableState, TableWrap, Th } from "@/components/common/DsTable"
import type { EmptyKind } from "@/components/state-pictures/StatePicture"
import { ColumnsMenu } from "@/components/table/ColumnsMenu"
import { useTableView } from "@/components/table/view"

export type Column<Row> = {
  key: string
  header: string
  cell: (row: Row) => ReactNode
  /** Makes the header sortable; returns the comparable value of a row. */
  sortValue?: (row: Row) => string | number | null | undefined
  // Numbers keep aligned digits; every cell stays left-aligned like its header.
  numeric?: boolean
  className?: string
}

/**
 * Table of a section (DS ib-table): typed columns, sortable headers (client-side, or controlled with
 * `sort` / `onSort`), optional whole-row link. The header stays in every state; loading (crest), error
 * (LoadError) and empty (EmptyState) are one centred body cell, and the block keeps `minHeight`, so it
 * does not jump. Wide tables scroll inside a focusable region. The frame is the one of every table: search, filters and
 * the columns menu on top, the count or the pages at the bottom.
 */
export function DataTable<Row>({ columns: all, rows, rowKey, rowHref, loading = false, error, onRetry, emptyMessage, errorMessage, emptyPicture, onReset, minHeight = 320, ariaLabel, defaultSort, sort, onSort, renderDetail, toolbar, footer }: {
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
  minHeight?: number
  ariaLabel: string
  defaultSort?: { field: string; direction: "asc" | "desc" }
  sort?: { field: string; direction: "asc" | "desc" }
  onSort?: (field: string) => void
  /** Search and filters, the top row inside the frame. */
  toolbar?: ReactNode
  /** The bottom row inside the frame. */
  footer?: ReactNode
  /** A full-width row under a row (an opened detail); null renders nothing. */
  renderDetail?: (row: Row) => ReactNode
}) {
  const t = useT()
  const signature = all.map((column) => column.key).join(".")
  const allKeys = useMemo(() => signature.split("."), [signature])
  const { cols, update, reset, changed } = useTableView({ table: `data.${signature}`, allKeys, identity: allKeys[0], defaultCols: allKeys, remote: false })
  const columns = cols.map((key) => all.find((column) => column.key === key)!)
  // A table of two or three columns has nothing to choose from.
  const menu = all.length > 3 && <span className="ml-auto"><ColumnsMenu cols={cols} allKeys={allKeys} identity={allKeys[0]} label={(key) => all.find((column) => column.key === key)?.header ?? key} onChange={(next) => update({ cols: next })} onReset={reset} resettable={changed} /></span>
  const [own, setOwn] = useState(defaultSort ?? { field: "", direction: "asc" as const })
  const active = sort ?? own
  const failed = error !== undefined && error !== null && error !== false
  function toggle(field: string) {
    if (onSort) return onSort(field)
    setOwn((prev) => ({ field, direction: prev.field === field && prev.direction === "asc" ? "desc" : "asc" }))
  }
  const sorted = useMemo(() => {
    if (!rows) return []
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
  }, [rows, all, active.field, active.direction, onSort])

  const state = loading ? "loading" : failed ? "error" : !rows || rows.length === 0 ? "empty" : "ready"
  return <TableWrap label={ariaLabel} minHeight={minHeight} toolbar={toolbar || menu ? <>{toolbar}{menu}</> : undefined}
    footer={footer ?? <span className="text-sm text-muted-foreground">{t("admin.table.totalCount", { total: rows?.length ?? 0 })}</span>}>
    <table aria-label={ariaLabel} aria-busy={loading} className="ib-table">
      <thead>
        <tr>{columns.map((column) => column.sortValue
          ? <SortTh key={column.key} label={column.header} field={column.key} activeField={active.field} direction={active.direction} onSort={toggle} num={column.numeric} />
          : <Th key={column.key} num={column.numeric}>{column.header}</Th>)}</tr>
      </thead>
      {state !== "ready" && <TableState colSpan={columns.length} kind={state}
        message={state === "error" ? errorMessage ?? t("admin.platformAnalytics.table.error") : emptyMessage ?? t("admin.platformAnalytics.table.empty")}
        picture={emptyPicture} onReset={state === "empty" ? onReset : undefined} error={error} onRetry={onRetry} />}
      {state === "ready" && <tbody>
        {sorted.map((row) => {
          const href = rowHref?.(row)
          const detail = renderDetail?.(row)
          return <Fragment key={rowKey(row)}>
            <tr className={href ? "relative" : undefined}>
              {columns.map((column, index) => <td key={column.key} className={`${column.numeric ? "ib-table__num" : ""} ${column.className ?? ""}`}>
                {href && index === 0
                  ? <Link href={href} className="after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-primary">{column.cell(row)}</Link>
                  : column.cell(row)}
              </td>)}
            </tr>
            {detail && <tr><td colSpan={columns.length} className="!h-auto !whitespace-normal !p-0">{detail}</td></tr>}
          </Fragment>
        })}
      </tbody>}
    </table>
  </TableWrap>
}
