"use client"

import { useT } from "@/i18n/useT"
import { EMPTY_USERS } from "@/components/analytics/emptyReports"
import { compareDelta } from "../overview/format"
import { AnalyticsBlock, AnalyticsChart, CsvExportButton, KpiTile, barOption, donutOption, lineOption, useAnalyticsResource, type ChartTheme } from "@/components/analytics"
import { formatNumber } from "@/lib/locale"
import { useRole } from "@/lib/useRole"
import type { UsersReport } from "@/api/platformAnalyticsOverview"
import { deltaOf, formatCount, previousLine } from "../overview/format"
import { PeopleTable } from "./PeopleTable"

/** Body of the "Users" section: the admin user stats bound to the period, activity, sign-in methods, event retention and, for super admins, the most active accounts. */
export function UsersAnalytics() {
  const t = useT()
  const { data, previous, loading, error, reload } = useAnalyticsResource<UsersReport>("users", {}, { defaults: EMPTY_USERS })
  const { can } = useRole()
  const failed = !!error
  const busy = loading || failed

  const registrationsEmpty = !data || data.Registrations.every((d) => d.New === 0)
  const activeEmpty = !data || data.ActiveByDay.every((d) => d.DAU === 0 && d.WAU === 0)
  const methods = (data?.Methods ?? []).filter((m) => m.Total > 0)
  const retention = data?.Retention
  const retentionEmpty = !retention || retention.One + retention.Two + retention.ThreePlus === 0

  const registrationsOption = data && !registrationsEmpty ? (theme: ChartTheme) => lineOption([
    { name: t("admin.platformAnalytics.users.series.registrations"), data: data.Registrations.map((d) => [d.Day, d.New]), area: true },
  ], { theme }) : undefined
  const activeOption = data && !activeEmpty ? (theme: ChartTheme) => lineOption([
    { name: t("admin.platformAnalytics.users.series.dau"), data: data.ActiveByDay.map((d) => [d.Day, d.DAU]), color: theme.palette[0] },
    { name: t("admin.platformAnalytics.users.series.wau"), data: data.ActiveByDay.map((d) => [d.Day, d.WAU]), color: theme.palette[1] },
  ], { theme }) : undefined
  const methodsOption = (theme: ChartTheme) => donutOption(methods.map((m) => ({ name: t(`admin.platformAnalytics.users.method.${m.Method}`), value: m.Total })), { theme })
  const retentionOption = retention && !retentionEmpty ? (theme: ChartTheme) => barOption(
    [t("admin.platformAnalytics.users.retention.one"), t("admin.platformAnalytics.users.retention.two"), t("admin.platformAnalytics.users.retention.threePlus")],
    [{ name: t("admin.platformAnalytics.users.retention.accounts"), data: [retention.One, retention.Two, retention.ThreePlus] }], { theme },
  ) : undefined

  return <div className="space-y-6">
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
      <KpiTile label={t("admin.platformAnalytics.users.kpi.total")} hint={t("admin.platformAnalytics.users.kpi.totalHint")} href="/users"
        value={formatCount(data?.Total)} loading={loading} failed={failed} />
      <KpiTile label={t("admin.platformAnalytics.users.kpi.blocked")} hint={t("admin.platformAnalytics.users.kpi.blockedHint")} href="/users"
        value={formatCount(data?.Blocked)} loading={loading} failed={failed} />
      <KpiTile label={t("admin.platformAnalytics.users.kpi.new")} hint={t("admin.platformAnalytics.users.kpi.newHint")}
        value={formatCount(data?.New.Value)} delta={previous ? deltaOf(data?.New) : undefined} sub={previous ? previousLine(data?.New) : undefined} loading={loading} failed={failed} />
      <KpiTile label={t("admin.platformAnalytics.users.kpi.active")} hint={t("admin.platformAnalytics.users.kpi.activeHint")}
        value={formatCount(data?.Active.Value)} delta={previous ? deltaOf(data?.Active) : undefined} sub={previous ? previousLine(data?.Active) : undefined} loading={loading} failed={failed} />
      <KpiTile label={t("admin.platformAnalytics.users.kpi.avgDaily")} hint={t("admin.platformAnalytics.users.kpi.avgDailyHint")}
        value={data ? formatNumber(data.AvgDailyActive, { maximumFractionDigits: 1 }) : undefined} delta={compareDelta(data?.AvgDailyActive, previous?.AvgDailyActive)} loading={loading} failed={failed} />
    </div>
    <div className="grid gap-4 xl:grid-cols-2">
      <AnalyticsBlock title={t("admin.platformAnalytics.users.series.registrationsTitle")}
        actions={<CsvExportButton section="users" table="registrations" disabled={busy || registrationsEmpty} />}>
        <AnalyticsChart option={registrationsOption} loading={loading} error={error} empty={registrationsEmpty} onRetry={reload} height={260}
          ariaLabel={t("admin.platformAnalytics.users.series.registrationsTitle")} />
      </AnalyticsBlock>
      <AnalyticsBlock title={t("admin.platformAnalytics.users.series.activeTitle")} hint={t("admin.platformAnalytics.users.series.activeHint")}
        actions={<CsvExportButton section="users" table="activity" disabled={busy || activeEmpty} />}>
        <AnalyticsChart option={activeOption} loading={loading} error={error} empty={activeEmpty} onRetry={reload} height={260}
          ariaLabel={t("admin.platformAnalytics.users.series.activeTitle")} />
      </AnalyticsBlock>
    </div>
    <div className="grid gap-4 xl:grid-cols-2">
      <AnalyticsBlock title={t("admin.platformAnalytics.users.methodsTitle")} hint={t("admin.platformAnalytics.users.methodsHint")}
        actions={<CsvExportButton section="users" table="methods" disabled={busy || methods.length === 0} />}>
        <AnalyticsChart option={methodsOption} loading={loading} error={error} empty={methods.length === 0} onRetry={reload} height={260}
          ariaLabel={t("admin.platformAnalytics.users.methodsTitle")} />
      </AnalyticsBlock>
      <AnalyticsBlock title={t("admin.platformAnalytics.users.retention.title")} hint={t("admin.platformAnalytics.users.retention.hint")}
        subtitle={retention ? t("admin.platformAnalytics.users.retention.never", { count: formatCount(retention.Never) }) : undefined}
        actions={<CsvExportButton section="users" table="retention" disabled={busy} />}>
        <AnalyticsChart option={retentionOption} loading={loading} error={error} empty={retentionEmpty} onRetry={reload} height={260}
          ariaLabel={t("admin.platformAnalytics.users.retention.title")} emptyMessage={t("admin.platformAnalytics.users.retention.empty")} />
      </AnalyticsBlock>
    </div>
    {can("analytics.users.read") && <PeopleTable />}
  </div>
}
