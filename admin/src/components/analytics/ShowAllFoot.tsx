"use client"

import { useT } from "@/i18n/useT"
import { Button } from "@/components/ui/button"

/** The foot of a long table cut to its first rows: how many there are and the way to see the rest in place. */
export function ShowAllFoot({ total, onShowAll }: { total: number; onShowAll: () => void }) {
  const t = useT()
  return <div className="flex w-full flex-wrap items-center justify-between gap-3">
    <span className="text-sm text-muted-foreground">{t("ui.table.totalCount", { total })}</span>
    <Button type="button" variant="outline" onClick={onShowAll}>{t("admin.platformAnalytics.table.showAll")}</Button>
  </div>
}
