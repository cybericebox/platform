"use client"

import { useT } from "@host/i18n/useT"
import type { CSSProperties, ReactNode, Ref } from "react"
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react"
import { EmptyState } from "@host/components/ui/empty-state"
import { LoadError } from "@host/components/ui/load-error"
import { LoadingArea } from "@host/components/ui/spinner"
import { Button } from "@host/components/ui/button"
import type { EmptyKind } from "@ui/state-pictures/StatePicture"
import { cn } from "@host/utils/cn"

// DS table kit (components/table/table.css, T7). The header is always rendered; loading, empty and error
// are ONE centred cell in a body under it (tbody.ib-table__state), and the block keeps `rows` x row height
// so loading -> empty / error -> data never jumps. Date cells use <time>, number columns .ib-table__num.

const ROW_H = 40
const HEAD_H = 36

// The pinned column gets its edge only while other columns are scrolled under it.
function markScrolled(event: React.UIEvent<HTMLDivElement>) {
  event.currentTarget.toggleAttribute("data-scrolled", event.currentTarget.scrollLeft > 0)
}

/** Focusable scroll region around a table. `rows` fixes the block height of the state row. `fill` makes it the one scroll container of an index page (UI-TABLES.md): it takes the page height from md up. */
export function TableWrap({ label, rows = 6, minHeight, fill, scrollRef, className, toolbar, footer, children }: {
  label: string
  rows?: number
  minHeight?: number
  fill?: boolean
  scrollRef?: Ref<HTMLDivElement>
  className?: string
  /** Search, filters and the columns menu: the top row inside the table's frame, always visible while the rows scroll. */
  toolbar?: ReactNode
  /** The bottom row of the table (pages, "show more"): inside its frame, always visible while the rows scroll. */
  footer?: ReactNode
  children: ReactNode
}) {
  // With `minHeight` the whole block (header + state) keeps that height, the state cell takes the rest.
  const style = { "--ib-state-h": minHeight ? `${Math.max(120, minHeight - HEAD_H)}px` : `${rows * ROW_H}px`, minHeight } as React.CSSProperties
  if (footer !== undefined || toolbar !== undefined) return <div className={cn("ib-table-frame flex min-w-0 flex-col overflow-hidden rounded-lg border border-(--ib-line) bg-(--ib-surface)", fill && "ib-table-frame--fill", className)}>
    {toolbar && <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-(--ib-line) p-3">{toolbar}</div>}
    <div ref={scrollRef} data-scroll-memory onScroll={markScrolled} role="region" tabIndex={0} aria-label={label} style={style} className={cn("ib-table-wrap min-h-0 [container-type:inline-size]", fill && "ib-table-wrap--fill")}>{children}</div>
    {footer && <div className="shrink-0 empty:hidden border-t border-(--ib-line) bg-[var(--ib-table-head)] px-3 py-2">{footer}</div>}
  </div>
  return <div ref={scrollRef} data-scroll-memory onScroll={markScrolled} role="region" tabIndex={0} aria-label={label} style={style} className={cn("ib-table-wrap [container-type:inline-size] rounded-lg border border-(--ib-line) bg-(--ib-surface)", fill && "ib-table-wrap--fill", className)}>{children}</div>
}

export type TableStateKind = "loading" | "empty" | "error"

/** The state body of a table: one full-width cell under the header, centred. */
export function TableState({ colSpan, kind, message, picture = "table", onReset, action, error, onRetry, loadingLabel }: {
  colSpan: number
  kind: TableStateKind
  message?: string
  /** What an empty table draws: what is missing; "search" when a search or the person's own filters found nothing. */
  picture?: EmptyKind
  /** Offered under an empty result of filters: puts them back to the defaults. */
  onReset?: () => void
  /** The button of a section with nothing in it yet (create, invite). */
  action?: ReactNode
  error?: unknown
  onRetry?: () => void
  loadingLabel?: string
}) {
  const t = useT()
  const cls = "ib-table__center sticky left-0 flex w-[100cqw] max-w-full min-h-[var(--ib-state-h,240px)] items-center justify-center"
  // The first cell of a row gets a left inset; the one state cell must not, or the table is wider than its frame.
  return <tbody className="ib-table__state"><tr><td colSpan={colSpan} className="!px-0"><div className={cls}>
    {kind === "loading" && <LoadingArea label={loadingLabel ?? t("ui.loading")} />}
    {kind === "error" && <LoadError className="w-full" message={message} error={error} onRetry={onRetry} selfRestores />}
    {kind === "empty" && <EmptyState className="w-full" picture={picture} message={message ?? t("ui.table.noData")}
      action={onReset ? <Button type="button" variant="outline" onClick={onReset}>{t("ui.table.resetFilters")}</Button> : action} />}
  </div></td></tr></tbody>
}

/** Sort header: `th[aria-sort]` with one button; `num` right-aligns numbers like their cells. */
export function SortTh({ label, field, activeField, direction, onSort, num, lead, className, style, children }: {
  label: string
  field: string
  activeField: string
  direction: "asc" | "desc"
  onSort: (field: string) => void
  num?: boolean
  /** Shown before the sort button (the select-all box of an index table). */
  lead?: ReactNode
  className?: string
  style?: CSSProperties
  children?: ReactNode
}) {
  const active = field === activeField
  const Icon = !active ? ArrowUpDown : direction === "asc" ? ArrowUp : ArrowDown
  return <th scope="col" className={cn(num && "ib-table__num", className)} style={style} aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}>
    <span className="inline-flex items-center gap-1.5">
      {lead}
      <button type="button" className="ib-table__sort" onClick={() => onSort(field)}>{label}<Icon aria-hidden="true" /></button>
      {children}
    </span>
  </th>
}

/** A plain (not sortable) column header. */
export function Th({ children, num, className }: { children?: ReactNode; num?: boolean; className?: string }) {
  return <th scope="col" className={cn(num && "ib-table__num", className)}>{children}</th>
}

/** A date cell: <time> with the machine value, the shown text comes from `children`. */
export function TimeText({ iso, children }: { iso?: string | null; children: ReactNode }) {
  if (!iso) return <>{children}</>
  return <time dateTime={iso}>{children}</time>
}
