"use client"
import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useMemo, useState } from "react"
import { getNotFoundStats, type NotFoundStats as Stats } from "@/api/errorJournal"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { AnalyticsChart } from "@/components/analytics/AnalyticsChart"
import { DataTable, type Column } from "@/components/analytics/DataTable"
import { lineOption } from "@/components/analytics/chartOptions"
import { SelectMenu } from "@ui/controls/select-menu"
import { formatNumber } from "@/lib/locale"
import { shortDay } from "@ui/table/shortDate"
import { notFoundPerDay } from "@/lib/errorJournal"

const DAY_MS = 86_400_000
const PERIODS = ["7", "30", "90"] as const

type Row = { Route: string; Hits: number }

export function NotFoundStats() {
  const t = useT()
  const [days, setDays] = useState<(typeof PERIODS)[number]>("30")
  const [reload, setReload] = useState(0)
  const [data, setData] = useState<{ key: string; stats: Stats } | null>(null)
  const [failure, setFailure] = useState<{ key: string; cause: unknown } | null>(null)
  const key = `${days}|${reload}`

  useEffect(() => {
    let active = true
    const now = Date.now()
    getNotFoundStats({ from: new Date(now - Number(days) * DAY_MS).toISOString(), to: new Date(now).toISOString() })
      .then((stats) => { if (active) { setData({ key, stats }); setFailure(null) } })
      .catch((cause) => { if (active) setFailure({ key, cause }) })
    return () => { active = false }
  }, [days, key])

  const failed = failure?.key === key ? failure : null
  const refreshing = !failed && data?.key !== key
  const stats = data?.stats
  const perDay = useMemo(() => (stats ? notFoundPerDay(stats) : []), [stats])
  const retry = useCallback(() => setReload((value) => value + 1), [])
  const columns: Column<Row>[] = [
    { key: "route", header: t("admin.errors.notFound.route"), cell: (row) => row.Route ? <span className="font-mono">{row.Route}</span> : <span className="text-muted-foreground">{t("admin.errors.notFound.unmatched")}</span>, sortValue: (row) => row.Route },
    { key: "hits", header: t("admin.errors.notFound.hits"), numeric: true, cell: (row) => formatNumber(row.Hits), sortValue: (row) => row.Hits },
  ]

  return (
    <div className="flex flex-col gap-4" aria-busy={refreshing}>
      <AnalyticsBlock title={t("admin.errors.notFound.chart")} hint={t("admin.errors.notFound.help")} subtitle={stats ? t("admin.errors.notFound.total", { count: formatNumber(stats.Total) }) : undefined}
        actions={<SelectMenu value={days} onChange={(value) => setDays(value as (typeof PERIODS)[number])} ariaLabel={t("admin.errors.filter.period")} className="min-w-44"
          options={PERIODS.map((value) => ({ value, label: t("admin.errors.notFound.period", { count: value }) }))} />}>
        <AnalyticsChart ariaLabel={t("admin.errors.notFound.chart")} loading={!data && !failed} error={failed ? failed.cause : undefined} onRetry={retry}
          errorMessage={t("admin.errors.notFound.loadError")} emptyMessage={t("admin.errors.notFound.empty")} empty={perDay.length === 0}
          option={(theme) => lineOption([{ name: t("admin.errors.notFound.hits"), data: perDay.map(([day, hits]) => [shortDay(`${day}T00:00`), hits]), area: true }], { theme, xType: "category", zoom: false, legend: false })} />
      </AnalyticsBlock>
      <AnalyticsBlock title={t("admin.errors.notFound.byRoute")}>
        <DataTable<Row> ariaLabel={t("admin.errors.notFound.byRoute")} columns={columns} rows={stats?.Routes} rowKey={(row) => row.Route || "_unmatched"} defaultSort={{ field: "hits", direction: "desc" }}
          loading={!data && !failed} error={failed ? failed.cause : undefined} onRetry={retry} errorMessage={t("admin.errors.notFound.loadError")}
          emptyMessage={t("admin.errors.notFound.empty")} search={{ label: t("admin.errors.notFound.search"), text: (row) => row.Route || t("admin.errors.notFound.unmatched") }} />
      </AnalyticsBlock>
    </div>
  )
}
