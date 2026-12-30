"use client"

import { useT } from "@host/i18n/useT"
import { Button } from "@host/components/ui/button"

/** "Reset filters": shown beside the filters only while some filter is set. */
export function ResetFilters({ active, onReset }: { active: boolean; onReset: () => void }) {
  const t = useT()
  if (!active) return null
  return <Button type="button" variant="outline" className="shrink-0 text-sm" onClick={onReset}>{t("ui.table.resetFilters")}</Button>
}
