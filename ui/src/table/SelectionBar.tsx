"use client"

import { useT } from "@host/i18n/useT"
import type { ReactNode } from "react"
import { Button } from "@host/components/ui/button"

/**
 * The selection bar (the idea of nexus SelectionBar.jsx): while rows are selected it takes the toolbar's place at the
 * same height (DS .ib-page-header__bulk), so nothing jumps: "N selected", "Select all M matching the filter", the page's bulk
 * actions, "Cancel".
 */
export function SelectionBar({ count, onClear, selectAll, children }: {
  count: number
  onClear: () => void
  /** Offered while more rows match the filter than are selected; `busy` while the other pages are being read. */
  selectAll?: { total: number; busy: boolean; onSelect: () => void }
  children: ReactNode
}) {
  const t = useT()
  return <div role="region" aria-label={t("ui.table.selection.label")} className="ib-page-header__bulk w-full flex-wrap">
    <span><b>{t("ui.table.selection.count", { count })}</b></span>
    {selectAll && <Button type="button" variant="ghost" busy={selectAll.busy} busyLabel={t("ui.busy.loading")} onClick={selectAll.onSelect}>{t("ui.table.selection.all", { total: selectAll.total })}</Button>}
    <span className="flex flex-wrap items-center gap-2">{children}</span>
    <span className="ib-page-header__end"><Button type="button" variant="ghost" onClick={onClear}>{t("ui.table.selection.clear")}</Button></span>
  </div>
}
