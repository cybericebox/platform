"use client"

import { useMemo, useState } from "react"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { AnalyticsChart } from "@/components/analytics/AnalyticsChart"
import { KpiTile } from "@/components/analytics/KpiTile"
import { useAnalyticsResource } from "@/components/analytics/useAnalyticsResource"
import { lineOption } from "@/components/analytics/chartOptions"
import type { ChartTheme } from "@/components/analytics/chartTheme"
import { periodRange, type PeriodPreset } from "@/components/analytics/period"
import { EMPTY_OVERVIEW } from "@/components/analytics/emptyReports"
import { deltaOf, formatCount } from "@/components/analytics/overview/format"
import { Segmented } from "@/components/ui/segmented"
import { useT } from "@/i18n/useT"
import type { OverviewReport } from "@/api/platformAnalyticsOverview"

const PERIODS = ["7d", "30d", "90d"] as const satisfies readonly PeriodPreset[]
type Period = (typeof PERIODS)[number]

/** The numbers of the platform over a period. Only for who may read analytics: it asks on its own. */
export function PeriodNumbers() {
  const t = useT()
  const [period, setPeriod] = useState<Period>("30d")
  const range = useMemo(() => periodRange(period), [period])
  const { data, loading, error, reload } = useAnalyticsResource<OverviewReport>("overview", range, { defaults: EMPTY_OVERVIEW })
  const failed = !!error && !data
  const attempts = t("admin.dashboard.period.attempts")
  const series = data?.Series.Activity
  const empty = !series || series.every((day) => day.Attempts === 0 && day.Solves === 0)
  const option = series && !empty ? (theme: ChartTheme) => lineOption([
    { name: attempts, data: series.map((day) => [day.Day, day.Attempts]), color: theme.palette[0] },
    { name: t("admin.dashboard.period.solves"), data: series.map((day) => [day.Day, day.Solves]), color: theme.palette[2] },
  ], { theme, zoom: false }) : undefined
  const rise = (value: number | undefined) => (value ? { text: `+${formatCount(value)}`, tone: "up" as const } : undefined)

  return <AnalyticsBlock title={t("admin.dashboard.period.title")}
    actions={<Segmented label={t("admin.platformAnalytics.period.label")} value={period} onChange={setPeriod} options={PERIODS.map((value) => ({ value, label: t(`admin.platformAnalytics.period.${value}`) }))} />}>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      <KpiTile label={t("admin.dashboard.period.users")} href="/analytics/users" loading={loading} failed={failed}
        value={data && formatCount(data.Users.Total)} delta={rise(data?.Users.New.Value)} sub={data?.Users.New.Value ? t("admin.dashboard.period.new") : undefined} />
      <KpiTile label={t("admin.dashboard.period.activeUsers")} href="/analytics/users" loading={loading} failed={failed}
        value={data && formatCount(data.Users.Active.Value)} delta={deltaOf(data?.Users.Active)} sub={deltaOf(data?.Users.Active) ? t("admin.dashboard.period.versus") : undefined} />
      <KpiTile label={t("admin.dashboard.period.registrations")} href="/analytics/events" loading={loading} failed={failed}
        value={data && formatCount(data.Participants.Registered.Value)} sub={data && t("admin.dashboard.period.approved", { count: formatCount(data.Participants.Approved.Value) })} />
      <KpiTile label={attempts} href="/analytics/catalog" loading={loading} failed={failed}
        value={data && formatCount(data.Activity.Attempts.Value)} sub={data && t("admin.dashboard.period.solved", { count: formatCount(data.Activity.Solves.Value) })} />
      <KpiTile label={t("admin.dashboard.period.mailFailed")} href="/analytics/notifications" loading={loading} failed={failed}
        value={data && formatCount(data.Mail.Failed.Value)} sub={data && t("admin.dashboard.period.mailSent", { count: formatCount(data.Mail.Sent.Value) })} />
    </div>
    <div className="mt-4">
      <AnalyticsChart option={option} loading={loading} error={error} empty={empty} onRetry={reload} height={220} ariaLabel={t("admin.dashboard.period.activity")} />
    </div>
  </AnalyticsBlock>
}
