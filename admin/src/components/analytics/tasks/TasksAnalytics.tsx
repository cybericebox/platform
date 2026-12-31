"use client"

import { useT } from "@/i18n/useT"
import { EMPTY_TASKS } from "@/components/analytics/emptyReports"
import { compareDelta } from "../overview/format"
import { AnalyticsChart, KpiTile, barOption, hBarOption, useAnalyticsResource } from "@/components/analytics"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { formatCount, formatPercent } from "@/components/analytics/events/format"
import type { TasksAnalytics as TasksReport } from "@/api/platformAnalyticsCatalog"
import { CatalogSummary } from "./CatalogSummary"
import { TaskUsageTable, levelLabel } from "./TaskUsageTable"


/**
 * Body of the "Catalog" section: KPIs of its use in events, usage by category and solve rate by level, then the state of the catalogue, the usage and
 * calibration table and the never-solved table.
 */
export function TasksAnalytics() {
  const t = useT()
  const { data, previous, loading, error, reload } = useAnalyticsResource<TasksReport>("tasks", {}, { defaults: EMPTY_TASKS })
  const failed = !!error
  const byCategory = (data?.ByCategory ?? []).map((c) => ({ name: c.Category, value: c.Uses }))
  const byLevel = (data?.ByLevel ?? []).filter((l) => l.TeamsTried > 0)
  const noRows = !loading && !failed && !!data && data.TasksTotal === 0

  return <div className="space-y-6">
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <KpiTile label={t("admin.platformAnalytics.tasks.kpi.used")} hint={t("admin.platformAnalytics.tasks.kpi.usedHint")}
        value={formatCount(data?.Totals.TasksUsed)} delta={compareDelta(data?.Totals.TasksUsed, previous?.Totals.TasksUsed)} loading={loading} failed={failed} />
      <KpiTile label={t("admin.platformAnalytics.tasks.kpi.uses")} hint={t("admin.platformAnalytics.tasks.kpi.usesHint")}
        value={formatCount(data?.Totals.Uses)} delta={compareDelta(data?.Totals.Uses, previous?.Totals.Uses)} loading={loading} failed={failed} />
      <KpiTile label={t("admin.platformAnalytics.tasks.kpi.solveRate")} hint={t("admin.platformAnalytics.tasks.kpi.solveRateHint")}
        value={formatPercent(data?.Totals.SolveRate)} delta={compareDelta(data?.Totals.SolveRate, previous?.Totals.SolveRate)} loading={loading} failed={failed} empty={noRows} />
      <KpiTile label={t("admin.platformAnalytics.tasks.kpi.neverSolved")} hint={t("admin.platformAnalytics.tasks.kpi.neverSolvedHint")}
        value={formatCount(data?.Totals.NeverSolved)} delta={compareDelta(data?.Totals.NeverSolved, previous?.Totals.NeverSolved, true)} loading={loading} failed={failed} />
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      <AnalyticsBlock title={t("admin.platformAnalytics.tasks.byCategory.title")} hint={t("admin.platformAnalytics.tasks.byCategory.hint")}>
        <AnalyticsChart option={(theme) => hBarOption(byCategory, { theme, name: t("admin.platformAnalytics.tasks.byCategory.series") })}
          loading={loading} error={error} empty={byCategory.length === 0} onRetry={reload} ariaLabel={t("admin.platformAnalytics.tasks.byCategory.title")} />
      </AnalyticsBlock>
      <AnalyticsBlock title={t("admin.platformAnalytics.tasks.byLevel.title")} hint={t("admin.platformAnalytics.tasks.byLevel.hint")}>
        <AnalyticsChart option={(theme) => barOption(byLevel.map((l) => levelLabel(l.Level)),
          [{ name: t("admin.platformAnalytics.tasks.byLevel.series"), data: byLevel.map((l) => Math.round(l.SolveRate * 100)) }],
          { theme, valueFormatter: (value) => `${value}%` })}
          loading={loading} error={error} empty={byLevel.length === 0} onRetry={reload} ariaLabel={t("admin.platformAnalytics.tasks.byLevel.title")} />
      </AnalyticsBlock>
    </div>
    <CatalogSummary />
    <TaskUsageTable variant="usage" tags={data?.Categories ?? []} levels={data?.Levels ?? []} />
    <TaskUsageTable variant="unsolved" tags={data?.Categories ?? []} levels={data?.Levels ?? []} />
  </div>
}
