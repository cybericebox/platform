"use client"

import { useT } from "@/i18n/useT"
import { exercisesOrigin } from "@/lib/origins"
import { CsvExportButton, type Column } from "@/components/analytics"
import { PagedTable } from "@/components/analytics/PagedTable"
import { formatCount, formatDuration, formatPercent } from "@/components/analytics/events/format"
import { t } from "@/i18n/t"
import type { TaskUsageRow } from "@/api/platformAnalyticsCatalog"
import {taskDifficultyKey} from "@ui/difficulty/difficulty"

export function levelLabel(level: string): string {
  return level ? t(taskDifficultyKey(level)) : "–"
}

function rowKey(row: TaskUsageRow): string {
  return `${row.ExerciseID}:${row.TaskID}`
}

function identityColumns(): Column<TaskUsageRow>[] {
  return [
    { key: "task", grow: 200, header: t("admin.platformAnalytics.tasks.col.task"), sortValue: (row) => row.Task || row.Exercise, cell: (row) => <span className="flex min-w-0 flex-col">
      <a href={`${exercisesOrigin}/detail?id=${encodeURIComponent(row.ExerciseID)}`} target="_blank" rel="noopener noreferrer" data-overflow-tip={row.Task || row.Exercise} className="truncate font-medium text-primary hover:underline max-md:whitespace-normal">{row.Task || row.Exercise}</a>
      {row.Task && row.Task !== row.Exercise && <span className="truncate text-xs text-muted-foreground max-md:whitespace-normal" data-overflow-tip={row.Exercise}>{row.Exercise}</span>}
    </span> },
    { key: "level", header: t("admin.platformAnalytics.tasks.col.level"), sortValue: (row) => row.Level, cell: (row) => levelLabel(row.Level), filterValues: (row) => row.Level ? [{ value: row.Level, label: levelLabel(row.Level) }] : [] },
    { key: "categories", header: t("admin.platformAnalytics.tasks.col.categories"), cell: (row) => row.Categories.length ? row.Categories.join(", ") : "–", filterValues: (row) => row.Categories.map((tag) => ({ value: tag, label: tag })) },
    { key: "eventsUsed", header: t("admin.platformAnalytics.tasks.col.events"), numeric: true, sortValue: (row) => row.EventsUsed, cell: (row) => formatCount(row.EventsUsed) },
    { key: "attempts", drop: 2, header: t("admin.platformAnalytics.tasks.col.attempts"), numeric: true, sortValue: (row) => row.Attempts, cell: (row) => formatCount(row.Attempts) },
  ]
}

function usageColumns(): Column<TaskUsageRow>[] {
  return [
    // The tags stay a filter here; the column waits in «Колонки», so the rest fits the frame.
    ...identityColumns().map((column) => (column.key === "categories" ? { ...column, optional: true } : column)),
    { key: "solves", header: t("admin.platformAnalytics.tasks.col.solves"), numeric: true, sortValue: (row) => row.Solves, cell: (row) => formatCount(row.Solves) },
    { key: "solveRate", header: t("admin.platformAnalytics.tasks.col.solveRate"), numeric: true, sortValue: (row) => (row.TeamsTried > 0 ? row.SolveRate : null),
      cell: (row) => row.TeamsTried > 0 ? formatPercent(row.SolveRate) : "–" },
    { key: "medianSolveSeconds", drop: 1, header: t("admin.platformAnalytics.tasks.col.median"), numeric: true, sortValue: (row) => row.MedianSolveSeconds,
      cell: (row) => <span className="whitespace-nowrap">{formatDuration(row.MedianSolveSeconds)}</span> },
    { key: "hintRate", optional: true, header: t("admin.platformAnalytics.tasks.col.hintRate"), numeric: true, sortValue: (row) => (row.TeamsEngaged > 0 ? row.HintRate : null),
      cell: (row) => row.TeamsEngaged > 0 ? formatPercent(row.HintRate) : "–" },
    { key: "calibration", header: t("admin.platformAnalytics.tasks.col.calibration"),
      cell: (row) => t(`admin.platformAnalytics.tasks.calibration.${row.Calibration}`) },
  ]
}

function unsolvedColumns(): Column<TaskUsageRow>[] {
  return [
    ...identityColumns(),
    { key: "teamsTried", header: t("admin.platformAnalytics.tasks.col.tried"), numeric: true, sortValue: (row) => row.TeamsTried, cell: (row) => formatCount(row.TeamsTried) },
  ]
}

/**
 * A table of the catalog tasks of the period, paged, searched, filtered and sorted on the server: the usage and
 * calibration, or only the tasks nobody solved.
 */
export function TaskUsageTable({ variant, tags, levels }: { variant: "usage" | "unsolved"; tags: readonly string[]; levels: readonly string[] }) {
  const t = useT()
  const unsolved = variant === "unsolved"
  return <PagedTable<TaskUsageRow> short section="tasks" path={unsolved ? "unsolved" : "table"} columns={unsolved ? unsolvedColumns() : usageColumns()} rowKey={rowKey}
    title={t(`admin.platformAnalytics.tasks.${variant}.title`)} hint={t(`admin.platformAnalytics.tasks.${variant}.hint`)}
    filters={[
      { key: "category", label: t("admin.platformAnalytics.tasks.col.categories"), type: "choice", ops: ["in"], options: tags.map((value) => ({ value, label: value })) },
      { key: "level", label: t("admin.platformAnalytics.tasks.col.level"), type: "choice", ops: ["in"], options: levels.map((value) => ({ value, label: levelLabel(value) })) },
    ]}
    actions={({ loading, error, empty, params }) => <CsvExportButton section="tasks" table={unsolved ? "unsolved" : "tasks"} params={params} disabled={loading || !!error || empty} />}
    ariaLabel={t(`admin.platformAnalytics.tasks.${variant}.title`)} emptyMessage={t(`admin.platformAnalytics.tasks.${variant}.empty`)} notFoundMessage={t("admin.platformAnalytics.tasks.usage.notFound")} errorMessage={t(`admin.platformAnalytics.tasks.${variant}.error`)}
    searchLabel={t("admin.platformAnalytics.tasks.search")} defaultSort={{ field: unsolved ? "teamsTried" : "eventsUsed", direction: "desc" }} />
}
