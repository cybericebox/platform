"use client"

import { useT } from "@host/i18n/useT"
import { Button } from "@host/components/ui/button"
import { SelectMenu } from "@ui/controls/select-menu"
import { Spinner } from "@host/components/ui/spinner"

export const PAGE_SIZES = [25, 50, 100]

export function TablePagination({ page, pageSize, total, cursor, busy, unknown, onPage, onPageSize }: {
  page: number
  pageSize: number
  /** null: a journal whose server does not count. */
  total: number | null
  /** A journal read by cursors: «Back / Next» without page numbers. */
  cursor?: { hasNext: boolean }
  busy?: boolean
  /** The rows are not here (the first load, or it failed): no number is claimed and nowhere to go. */
  unknown?: boolean
  onPage: (page: number) => void
  onPageSize: (pageSize: number) => void
}) {
  const t = useT()
  const pages = Math.max(1, Math.ceil((total ?? 0) / pageSize))
  const forward = !unknown && (cursor ? cursor.hasNext : page < pages)
  // The total on the left and the size on the right. The page number and the page buttons, exactly in the middle, only
  // where there is another page to go to. Where the foot is narrow the buttons take a line of their own, half of it each.
  const several = !unknown && (cursor ? cursor.hasNext || page > 1 : pages > 1)
  return <div className="@container w-full shrink-0 text-[13px] text-(--ib-dim) sm:text-sm">
    <div data-table-foot className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 @xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 @xl:gap-x-4">
        {(unknown || total !== null) && <span className="whitespace-nowrap">{t("ui.table.totalCount", { total: unknown ? "—" : total! })}</span>}
        {!cursor && several && <span className="whitespace-nowrap">{t("ui.table.pageOf", { page, pages })}</span>}
        {busy && <span className="inline-flex w-5 justify-center"><Spinner size="sm" label={t("ui.table.updating")} /></span>}
      </div>
      {several ? <div className="order-last col-span-2 grid grid-cols-2 gap-2 @xl:order-none @xl:col-span-1 @xl:flex">
        <Button type="button" variant="outline" className="px-3 sm:px-4" disabled={busy || unknown || page <= 1} onClick={() => onPage(page - 1)}>{t("ui.table.previous")}</Button>
        <Button type="button" variant="outline" className="px-3 sm:px-4" disabled={busy || !forward} onClick={() => onPage(page + 1)}>{t("ui.table.next")}</Button>
      </div> : <span className="hidden @xl:block" />}
      <div className="flex items-center justify-end gap-2">
        <span>{t("ui.table.perPage")}</span>
        <SelectMenu value={String(pageSize)} onChange={(value) => onPageSize(Number(value))}
          options={PAGE_SIZES.map((value) => ({ value: String(value), label: String(value) }))}
          ariaLabel={t("ui.table.perPage")} className="w-18 @xl:w-20" disabled={busy} />
      </div>
    </div>
  </div>
}
