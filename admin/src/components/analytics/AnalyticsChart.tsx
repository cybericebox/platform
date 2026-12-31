"use client"

import { useT } from "@/i18n/useT"
import { lazy, Suspense, type CSSProperties } from "react"
import type { EChartsOption } from "echarts"
import { EmptyState } from "@/components/ui/empty-state"
import type { EmptyKind } from "@ui/state-pictures/StatePicture"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { useMediaQuery } from "@/components/shell/useMediaQuery"
import { useChartTheme, type ChartTheme } from "./chartTheme"
import type { ChartOption } from "./chartOptions"
import { CHART_LOCALE } from "./chartLocaleName"

// echarts is heavy: load it on the first chart only, with the Ukrainian locale registered first.
const ReactECharts = lazy(async () => {
  await import("./echartsLocale")
  return import("echarts-for-react")
})

// A chart whose every value is zero says «no data» instead of drawing flat lines.
function allZero(option: ChartOption | undefined): boolean {
  const series = option?.series
  if (!Array.isArray(series) || series.length === 0) return false
  const values = series.flatMap((item) => Array.isArray(item?.data) ? item.data as unknown[] : [])
  if (values.length === 0) return false
  return values.every((point) => {
    const raw = Array.isArray(point) ? point[point.length - 1] : point && typeof point === "object" ? (point as { value?: unknown }).value : point
    const value = Array.isArray(raw) ? raw[raw.length - 1] : raw
    return typeof value === "number" && value === 0
  })
}

// On a phone the legend above a chart wraps: the plot starts under a line for each of its names, so none covers the axis.
export function roomForLegend(option: ChartOption | undefined): ChartOption | undefined {
  const legend = option?.legend as { show?: boolean; top?: unknown } | undefined
  const series = option?.series
  if (!option || !legend || legend.show === false || legend.top !== 0 || !Array.isArray(series) || series.length < 2) return option
  return { ...option, grid: { ...(option.grid as object), top: 12 + 22 * series.length } }
}

// Which empty picture stands for a chart that has no data: the shape it would have had.
function kindOf(option: ChartOption | undefined): EmptyKind {
  const first = (Array.isArray(option?.series) ? option.series[0] : option?.series) as { type?: string; areaStyle?: unknown } | undefined
  if (first?.type === "pie") return "donut"
  if (first?.type === "bar") return (option?.xAxis as { type?: string } | undefined)?.type === "value" ? "bars" : "columns"
  return first?.areaStyle ? "area" : "line"
}

/**
 * The chart block every analytics section uses. Constant height; loading (crest),
 * error (LoadError) and empty (EmptyState) are centred inside that same block, so
 * nothing jumps between states. `option` is an ECharts option, or a function of the
 * current chart theme (light/dark) - build it with lineOption / barOption / hBarOption
 * / donutOption from chartOptions.ts.
 */
export function AnalyticsChart({ option, loading = false, error, empty = false, height = 320, ariaLabel, emptyMessage, emptyKind, errorMessage, onRetry, onEvents, className }: {
  option?: ChartOption | ((theme: ChartTheme) => ChartOption)
  loading?: boolean
  error?: unknown
  empty?: boolean
  height?: number
  ariaLabel: string
  emptyMessage?: string
  /** The empty picture when the option has no series to tell it by. */
  emptyKind?: EmptyKind
  errorMessage?: string
  onRetry?: () => void
  /** ECharts event handlers by event name, e.g. { click: (params) => … }. */
  onEvents?: Record<string, (params: never) => void>
  className?: string
}) {
  const t = useT()
  const theme = useChartTheme()
  const failed = error !== undefined && error !== null && error !== false
  const narrow = useMediaQuery("(max-width: 640px)", false)
  const made = typeof option === "function" ? option(theme) : option
  const resolved = narrow ? roomForLegend(made) : made
  const state = loading ? "loading" : failed ? "error" : empty || !option || allZero(resolved) ? "empty" : "ready"
  // Only the canvas is an image: the state components keep their own roles (a retry button inside role=img is unreachable).
  return <div className={className} style={{ height, "--analytics-block-h": `${height}px` } as CSSProperties} role={state === "ready" ? "img" : undefined} aria-label={state === "ready" ? ariaLabel : undefined} aria-busy={loading}>
    {state === "loading" && <LoadingArea className="h-full w-full" label={t("admin.loading")} />}
    {state === "error" && <LoadError className="h-full" message={errorMessage ?? t("admin.platformAnalytics.chart.error")} error={error} onRetry={onRetry} />}
    {state === "empty" && <EmptyState className="h-full" picture={emptyKind ?? kindOf(resolved)} message={emptyMessage ?? t("admin.platformAnalytics.chart.empty")} />}
    {state === "ready" && resolved && (
      <Suspense fallback={<LoadingArea className="h-full w-full" label={t("admin.loading")} />}>
        <ReactECharts style={{ height: "100%", width: "100%" }} option={resolved as EChartsOption} opts={{ locale: CHART_LOCALE }} onEvents={onEvents} notMerge />
      </Suspense>
    )}
  </div>
}
