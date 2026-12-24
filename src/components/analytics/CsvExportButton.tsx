"use client"

import { apiGetBlob } from "@/api/client"
import { exportUrl, type AnalyticsParams } from "@/api/platformAnalytics"
import { PageMenu } from "@/components/ui/page-menu"
import { saveFile } from "@/lib/csv"
import { useOptionalPeriodQuery } from "./useOptionalPeriodQuery"

// A CSV is one period's table: the comparison switch does not apply to it.
function withoutCompare<T extends { compare?: unknown }>(query: T): Omit<T, "compare"> {
  const rest = { ...query }
  delete rest.compare
  return rest
}

/**
 * The "⋯" of a block with its export: /api/analytics/<section>/export.csv?table=... read through the authenticated
 * client and saved. Inside SectionPage the chosen period is added. The crest shows in the button while it runs.
 */
export function CsvExportButton({ section, table, params, disabled = false }: { section: string; table: string; params?: AnalyticsParams; disabled?: boolean }) {
  const period = useOptionalPeriodQuery()
  return <PageMenu disabled={disabled} onExport={async () => {
    const { blob, filename } = await apiGetBlob(exportUrl(section, { ...withoutCompare(period()), ...params, table }))
    saveFile(blob, filename ?? `${section.replace(/\//g, "-")}-${table}.csv`)
  }} />
}
