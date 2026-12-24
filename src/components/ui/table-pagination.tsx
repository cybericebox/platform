"use client"

import { useT } from "@/i18n/useT"
import { Button } from "@/components/ui/button"
import { SelectMenu } from "@/components/ui/select-menu"

const PAGE_SIZES = [25, 50, 100]

// A background page change never shows a loader or disables the buttons: the rows stay until the next page arrives.
export function TablePagination({ page, pageSize, total, onPage, onPageSize }: {
  page: number
  pageSize: number
  total: number
  onPage: (page: number) => void
  onPageSize: (pageSize: number) => void
}) {
  const t = useT()
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 pt-3 text-sm text-muted-foreground sm:grid-cols-[1fr_auto_1fr]">
    <span className="col-span-2 sm:col-span-1">{t("admin.table.summary", { total, page, pages })}</span>
    <div className="flex flex-wrap items-center gap-1.5 sm:justify-center">
      <Button type="button" variant="outline" className="px-3 sm:px-4" disabled={page <= 1} onClick={() => onPage(page - 1)}>{t("admin.table.previous")}</Button>
      <Button type="button" variant="outline" className="px-3 sm:px-4" disabled={page >= pages} onClick={() => onPage(page + 1)}>{t("admin.table.next")}</Button>
    </div>
    <div className="flex items-center justify-end gap-1.5">
      <span className="sr-only sm:not-sr-only">{t("admin.table.perPage")}</span>
      <SelectMenu value={String(pageSize)} onChange={(value) => onPageSize(Number(value))}
        options={PAGE_SIZES.map((value) => ({ value: String(value), label: String(value) }))}
        ariaLabel={t("admin.table.perPage")} className="w-20" />
    </div>
  </div>
}
