"use client"

import { useT } from "@/i18n/useT"
import { useMemo, useState, type ReactNode } from "react"
import { ChevronLeft, ChevronRight, Pencil, RefreshCw, X } from "lucide-react"
import { getTimeline, type Reservation } from "@/api/resourceCalendar"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { Segmented } from "@/components/ui/segmented"
import { TagLine } from "@/components/ui/tag-line"
import { DataTable, type Column } from "@/components/analytics/DataTable"
import { AnalyticsChart } from "@/components/analytics/AnalyticsChart"
import type { ChartTheme } from "@/components/analytics/chartTheme"
import { Button, dangerIconClass } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { SelectMenu } from "@ui/controls/select-menu"
import { t } from "@/i18n/t"
import { formatBytes, formatCpu } from "@/lib/infrastructureMonitoring"
import { formatDateTime } from "@/lib/locale"
import { attentionIDs, buildMaintenanceTracks, buildTimelineModel, rangeFrom, type Bar, type MaintenanceBand, type Resource } from "@/lib/resourceCalendar"
import { LiveSign } from "@ui/live/LiveSign"
import { Badge, formatAmount, formatWindow, useCalendarResource } from "./resourceView"
import { timelineOption } from "./timelineOption"

const DAY_OPTIONS = [1, 3, 7, 14, 31]
const startOfToday = () => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate()) }

// Legend swatches use the same tokens as the chart (series colours, --ib-warn, --ib-danger), so both themes match.
type Swatch = { label: string; color: string; dashed?: boolean; fill?: number }

function Legend({ items }: { items: Swatch[] }) {
  const t = useT()
  return <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[length:var(--ib-fs-13)] text-muted-foreground" aria-label={t("admin.resources.timeline.legend")}>
    {items.map((item) => <li key={item.label} className="flex items-center gap-1.5">
      <span aria-hidden className="inline-block h-3 w-4 rounded-sm border" style={{ borderColor: item.color, borderStyle: item.dashed ? "dashed" : "solid", background: `color-mix(in srgb, ${item.color} ${item.fill ?? 40}%, transparent)` }} />{item.label}
    </li>)}
  </ul>
}

/** Hatched amber band: «the agent gives the platform no capacity here». */
const MAINTENANCE_BAND = "block h-full w-full rounded-sm border border-[var(--ib-warn)] bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--ib-warn)_35%,transparent)_0_4px,color-mix(in_srgb,var(--ib-warn)_8%,transparent)_4px_8px)] focus-visible:outline-2 focus-visible:outline-[var(--ib-action)]"

function maintenanceText(band: MaintenanceBand) {
  const { window } = band
  const from = formatDateTime(window.From)
  const to = window.To ? formatDateTime(window.To) : t("admin.resources.timeline.maintenanceNoEnd")
  const hasLeft = window.Left.CPUMillicores > 0 || window.Left.MemoryBytes > 0
  return [window.Name, window.Reason, `${from} – ${to}`, hasLeft ? t("admin.resources.timeline.maintenanceLeft", { amount: formatAmount(window.Left) }) : ""].filter(Boolean).join("\n")
}

export type TimelineTabProps = {
  canWrite: boolean
  onEdit: (target: { eventID: string; name: string }) => void
  onReplan: (reservation: Reservation) => void
  onCancel: (target: { eventID: string; name: string }) => void
  /** Bumped by the page after a save, so the chart reloads. */
  version: number
}

// The gravest state is the one shown when only one fits.
const TONE_WEIGHT = { muted: 0, ok: 1, warn: 2, danger: 3 }

export function TimelineTab({ canWrite, onEdit, onReplan, onCancel, version }: TimelineTabProps) {
  const t = useT()
  const [start, setStart] = useState(startOfToday)
  const [days, setDays] = useState(7)
  const range = useMemo(() => rangeFrom(start, days), [start, days])
  const { data, error, updatedAt, refresh } = useCalendarResource("timeline", () => getTimeline(range.from, range.to), true, `${range.from}|${range.to}|${version}`)

  const cpu = useMemo(() => (data ? buildTimelineModel(data, "cpu") : null), [data])
  const memory = useMemo(() => (data ? buildTimelineModel(data, "memory") : null), [data])
  const tracks = useMemo(() => (data ? buildMaintenanceTracks(data) : []), [data])
  const attention = useMemo(() => (data ? attentionIDs(data) : new Set<string>()), [data])
  const shift = (direction: -1 | 1) => setStart((current) => new Date(current.getFullYear(), current.getMonth(), current.getDate() + direction * days))

  const empty = data !== null && (data.Reservations ?? []).length === 0 && (cpu?.pool ?? 0) === 0 && cpu?.capacity === null
  const [shown, setShown] = useState<Resource>("cpu")
  const shownModel = shown === "cpu" ? cpu : memory

  function chartOption(resource: Resource, model: NonNullable<typeof cpu>) {
    const format = (value: number) => (resource === "cpu" ? formatCpu(value) : formatBytes(value))
    return (theme: ChartTheme) => timelineOption(model, resource, theme, {
      capacity: t("admin.resources.timeline.capacity"), pool: t("admin.resources.timeline.pool"), conflict: t("admin.resources.timeline.conflict"), format,
      tooltip: (bar: Bar) => `${bar.label}<br/>${formatWindow(new Date(bar.from).toISOString(), new Date(bar.to).toISOString())}<br/>${format(bar.size)}${bar.covered ? "" : `<br/>${t("admin.resources.uncovered")}`}`,
    })
  }

  function openBar(bar: Bar) {
    if (bar.kind === "event" && bar.eventID) onEdit({ eventID: bar.eventID, name: bar.label })
  }

  const nameOf = (reservation: Reservation) => reservation.Kind === "event" ? reservation.EventName || reservation.EventTag : t("admin.resources.timeline.kindBooking")
  const [now] = useState(() => Date.now())
  const timeState = (reservation: Reservation) => Date.parse(reservation.To) <= now ? [] : Date.parse(reservation.From) > now
    ? [{ value: "upcoming", label: t("admin.resources.stats.upcoming"), tone: "muted" as const, text: t("admin.resources.stats.upcoming") }]
    : [{ value: "now", label: t("admin.resources.stats.now"), tone: "ok" as const, text: t("admin.resources.stats.now") }]
  const statesOf = (reservation: Reservation) => [
    ...timeState(reservation),
    ...(!reservation.Covered ? [{ value: "uncovered", label: t("admin.resources.uncovered"), tone: "warn" as const, text: t("admin.resources.uncovered") }] : []),
    ...(reservation.Unplaced > 0 ? [{ value: "unplaced", label: t("admin.resources.unplacedState"), tone: "danger" as const, text: t("admin.resources.unplaced", { count: reservation.Unplaced }) }] : []),
    ...(attention.has(reservation.ID) && reservation.Covered ? [{ value: "conflict", label: t("admin.resources.timeline.inConflict"), tone: "danger" as const, text: t("admin.resources.timeline.inConflict") }] : []),
    ...((reservation.Alarms ?? []).length > 0 ? [{ value: "alarms", label: t("admin.resources.tabs.alarms"), tone: "warn" as const, text: t("admin.resources.alarmsCount", { count: (reservation.Alarms ?? []).length }) }] : []),
  ]
  const columns: Column<Reservation>[] = [
    { key: "name", header: t("admin.resources.col.reservation"), sortValue: nameOf, cell: (reservation) => <span className="font-medium">{nameOf(reservation)}</span> },
    { key: "window", header: t("admin.resources.col.window"), sortValue: (reservation) => reservation.From, className: "!whitespace-normal min-w-36", cell: (reservation) => <span className="text-muted-foreground tabular-nums">{formatWindow(reservation.From, reservation.To)}</span> },
    { key: "size", header: t("admin.resources.col.allocated"), sortValue: (reservation) => reservation.Size.CPUMillicores, cell: (reservation) => formatAmount(reservation.Size) },
    { key: "used", header: t("admin.resources.col.used"), sortValue: (reservation) => reservation.Used.CPUMillicores, cell: (reservation) => <span className="text-muted-foreground">{formatAmount(reservation.Used)}</span> },
    { key: "placement", header: t("admin.resources.col.agent"), filterValues: (reservation) => (reservation.Placement ?? []).map((share) => ({ value: share.AgentName, label: share.AgentName })), className: "!whitespace-normal", cell: (reservation) => <span className="text-muted-foreground">{(reservation.Placement ?? []).map((share) => `${share.AgentName} ×${share.Units}`).join(", ") || "—"}</span> },
    { key: "state", header: t("admin.resources.col.state"), filterValues: statesOf, cell: (reservation) => <TagLine tags={[...statesOf(reservation)].sort((a, b) => TONE_WEIGHT[b.tone] - TONE_WEIGHT[a.tone]).map((state) => ({ key: state.value, text: state.text, badge: <Badge tone={state.tone}>{state.text}</Badge> }))} /> },
  ]
  const rowActions = (reservation: Reservation) => {
    if (reservation.Kind !== "event") return null
    const name = nameOf(reservation)
    const button = (action: string, icon: ReactNode, onClick: () => void, className?: string) => <HoverTooltip text={action}><Button type="button" variant="ghost" size="icon" className={className} aria-label={t("admin.resources.actionNamed", { action, name })} onClick={onClick}>{icon}</Button></HoverTooltip>
    return <span className="inline-flex items-center gap-1">
      {button(t(canWrite ? "admin.resources.edit" : "admin.resources.view"), <Pencil className="h-4 w-4" aria-hidden />, () => onEdit({ eventID: reservation.EventID, name }))}
      {canWrite && button(t("admin.resources.replan.action"), <RefreshCw className="h-4 w-4" aria-hidden />, () => onReplan(reservation))}
      {canWrite && button(t("admin.resources.cancel.action"), <X className="h-4 w-4" aria-hidden />, () => onCancel({ eventID: reservation.EventID, name }), dangerIconClass)}
    </span>
  }
  const settled = data !== null && !empty

  return <div className={settled ? "space-y-4" : "flex min-h-0 flex-1 flex-col gap-4"}>
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="icon" aria-label={t("admin.resources.timeline.prev")} onClick={() => shift(-1)}><ChevronLeft className="h-4 w-4" aria-hidden /></Button>
      <Button type="button" variant="outline" onClick={() => setStart(startOfToday())}>{t("admin.resources.timeline.today")}</Button>
      <Button type="button" variant="outline" size="icon" aria-label={t("admin.resources.timeline.next")} onClick={() => shift(1)}><ChevronRight className="h-4 w-4" aria-hidden /></Button>
      <SelectMenu value={String(days)} onChange={(value) => setDays(Number(value))} ariaLabel={t("admin.resources.timeline.range")} className="min-w-36 text-sm"
        options={DAY_OPTIONS.map((value) => ({ value: String(value), label: t("admin.resources.timeline.days", { count: value }) }))} />
      <span className="text-sm text-muted-foreground tabular-nums">{formatWindow(range.from, range.to)}</span>
      <span className="ml-auto flex items-center gap-2">
        <LiveSign updatedAt={updatedAt ?? 0} offline={!!error} />
      </span>
    </div>

    {error && data === null ? <LoadError className="flex-1" message={t("admin.resources.timeline.loadError")} error={error} onRetry={() => void refresh(true)} />
      : data === null ? <LoadingArea className="flex-1" label={t("admin.loading")} />
      : empty ? <EmptyState className="flex-1" picture="area" message={t("admin.resources.timeline.empty")} />
      : <>
        {(data.Conflicts ?? []).length > 0 && <AnalyticsBlock title={t("admin.resources.timeline.conflicts")}><div className="space-y-3 text-sm" data-testid="timeline-conflicts">
            {(data.Conflicts ?? []).map((conflict) => {
              const inside = (data.Reservations ?? []).filter((reservation) => (conflict.ReservationIDs ?? []).includes(reservation.ID))
              const first = inside.find((reservation) => reservation.Kind === "event")
              return <div key={`${conflict.From}-${conflict.To}`} className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <Badge tone="danger">{t(conflict.PoolShort ? "admin.resources.conflict.pool" : "admin.resources.conflict.range")}</Badge>
                    <span className="tabular-nums">{formatWindow(conflict.From, conflict.To)}</span>
                    <span className="text-muted-foreground">{t("admin.resources.conflict.short", { amount: formatAmount(conflict.Short) })}</span>
                    {conflict.Unplaced > 0 && <span className="text-muted-foreground">{t("admin.resources.conflict.unplaced", { count: conflict.Unplaced })}</span>}
                  </p>
                  {inside.length > 0 && <p className="text-muted-foreground">{inside.map(nameOf).join(", ")}</p>}
                </div>
                {canWrite && first && <Button type="button" variant="outline" onClick={() => onEdit({ eventID: first.EventID, name: nameOf(first) })}>{t("admin.resources.timeline.editConflict")}</Button>}
              </div>
            })}
          </div></AnalyticsBlock>}

        <AnalyticsBlock title={t("admin.resources.timeline.reservations")}>
          <DataTable cards columns={columns} rows={data.Reservations ?? []} rowKey={(reservation) => reservation.ID} ariaLabel={t("admin.resources.timeline.reservations")} defaultSort={{ field: "window", direction: "asc" }}
            emptyMessage={t("admin.resources.timeline.noReservations")} search={{ label: t("admin.resources.timeline.search"), text: nameOf }}
            rowActions={rowActions} actionsLabel={t("admin.resources.col.actions")} />
        </AnalyticsBlock>

        {shownModel && <AnalyticsBlock title={t("admin.resources.timeline.graph")}
          actions={<Segmented<Resource> label={t("admin.resources.timeline.graph")} value={shown} onChange={setShown} options={(["cpu", "memory"] as const).map((value) => ({ value, label: t(`admin.resources.${value}`) }))} />}>
          <div className="space-y-2">
            <Legend items={[
              { label: t("admin.resources.timeline.kindEvent"), color: "var(--ib-s1)" },
              { label: t("admin.resources.timeline.kindBooking"), color: "var(--ib-s3)" },
              { label: t("admin.resources.uncovered"), color: "var(--ib-warn)", dashed: true, fill: 25 },
              { label: t("admin.resources.timeline.pool"), color: "var(--ib-line)", fill: 60 },
              { label: t("admin.resources.timeline.conflict"), color: "var(--ib-danger)", fill: 15 },
              ...(tracks.length > 0 ? [{ label: t("admin.resources.timeline.maintenanceLegend"), color: "var(--ib-warn)", fill: 30 }] : []),
            ]} />
            <AnalyticsChart height={320} option={chartOption(shown, shownModel)} ariaLabel={t("admin.resources.timeline.chartLabel", { resource: t(`admin.resources.${shown}`) })}
              onEvents={{ click: (params: { data?: { bar?: Bar } }) => { if (params.data?.bar) openBar(params.data.bar) } }} />
            {shownModel.capacity === null && <p className="text-sm text-muted-foreground">{t("admin.resources.timeline.noCapacity")}</p>}
            {shownModel.unlimited && <p className="text-sm text-muted-foreground" data-testid={`unlimited-${shown}`}>{t("admin.resources.timeline.unlimited", { resource: t(`admin.resources.${shown}`) })}</p>}
          </div>
        </AnalyticsBlock>}

        {(tracks.length > 0 || !data.MaintenanceReported) && <AnalyticsBlock title={t("admin.resources.timeline.maintenance")}><div className="space-y-2" data-testid="timeline-maintenance">
            {tracks.map((track) => <div key={track.agentID} className="flex items-center gap-3 text-sm">
              <span className="w-32 shrink-0 truncate font-medium" data-overflow-tip={track.agentName}>{track.agentName}</span>
              <div className="relative h-7 flex-1 rounded-sm bg-muted" role="group" aria-label={t("admin.resources.timeline.maintenanceTrack", { agent: track.agentName })}>
                {track.bands.map((band) => <div key={`${band.window.From}-${band.window.Name}`} className="absolute inset-y-0" style={{ left: `${band.left}%`, width: `max(${band.width}%, 24px)` }}>
                  <HoverTooltip text={maintenanceText(band)} className="flex h-full w-full">
                    <button type="button" className={MAINTENANCE_BAND} aria-label={maintenanceText(band).replace(/\n/g, ", ")} />
                  </HoverTooltip>
                </div>)}
              </div>
            </div>)}
            {!data.MaintenanceReported && <p className="text-sm text-muted-foreground" data-testid="maintenance-not-reported">{t("admin.resources.timeline.maintenanceNotReported")}</p>}
          </div></AnalyticsBlock>}

      </>}
  </div>
}
