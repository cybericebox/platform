"use client"

import { useT } from "@/i18n/useT"
import type { Amount, Stats } from "@/api/resourceCalendar"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { DataTable, type Column } from "@/components/analytics/DataTable"
import { KpiTile } from "@/components/analytics/KpiTile"
import { LoadError } from "@/components/ui/load-error"
import { t } from "@/i18n/t"
import { Badge, formatAmount, formatWindow } from "./resourceView"
import { ObservationFacts } from "./ObservationFacts"

type AgentStat = NonNullable<Stats["Agents"]>[number]
type EventStat = NonNullable<Stats["Events"]>[number]

/** An amount as a column: sorted by its CPU, then by its memory. */
export function amountColumn<Row>(key: string, header: string, of: (row: Row) => Amount | null | undefined): Column<Row> {
  return { key, header, cell: (row) => formatAmount(of(row)), sortValue: (row) => (of(row)?.CPUMillicores ?? 0) + (of(row)?.MemoryBytes ?? 0) / 2 ** 50 }
}
const eventName = (row: EventStat) => row.EventName || row.EventTag
const state = (value: string, label: string) => ({ value, label })
const agentStates = (row: AgentStat) => [
  ...(row.Used ? [] : [state("unused", t("admin.resources.stats.notUsed"))]),
  row.Connected ? state("online", t("admin.resources.stats.online")) : state("offline", t("admin.resources.stats.offline")),
]
const eventStates = (row: EventStat) => [
  row.Upcoming ? state("upcoming", t("admin.resources.stats.upcoming")) : state("now", t("admin.resources.stats.now")),
  ...(row.Covered ? [] : [state("uncovered", t("admin.resources.uncovered"))]),
]

export function StatsTab({ stats, error, onRetry }: { stats: Stats | null; error: unknown; onRetry: () => void }) {
  const t = useT()
  const loading = stats === null && !error
  const failed = stats === null ? error : undefined
  const help = t("admin.resources.stats.accountingHelp")
  const agents: Column<AgentStat>[] = [
    { key: "agent", header: t("admin.resources.col.agent"), sortValue: (row) => row.Name, cell: (row) => <span className="font-medium text-foreground">{row.Name}</span> },
    amountColumn("capacity", t("admin.resources.col.capacity"), (row) => row.Capacity),
    amountColumn("allocated", t("admin.resources.col.allocated"), (row) => row.Allocated),
    amountColumn("inUse", t("admin.resources.col.inUse"), (row) => row.InUse),
    amountColumn("free", t("admin.resources.col.free"), (row) => row.Free),
    { key: "state", header: t("admin.resources.col.state"), filterValues: agentStates, sortValue: (row) => agentStates(row).map((s) => s.label).join(),
      cell: (row) => <span className="inline-flex flex-wrap gap-1.5">{agentStates(row).map((s) => <Badge key={s.value} tone={s.value === "offline" ? "warn" : s.value === "online" ? "ok" : "muted"}>{s.label}</Badge>)}</span> },
  ]
  const events: Column<EventStat>[] = [
    { key: "event", header: t("admin.resources.col.event"), sortValue: eventName, cell: (row) => <span className="font-medium text-foreground">{eventName(row)}</span> },
    { key: "window", header: t("admin.resources.col.window"), sortValue: (row) => Date.parse(row.From), cell: (row) => <span className="whitespace-nowrap">{formatWindow(row.From, row.To)}</span> },
    amountColumn("allocated", t("admin.resources.col.allocated"), (row) => row.Allocated),
    amountColumn("inUse", t("admin.resources.col.inUse"), (row) => row.InUse),
    amountColumn("free", t("admin.resources.col.free"), (row) => row.Free),
    { key: "state", header: t("admin.resources.col.state"), filterValues: eventStates, sortValue: (row) => eventStates(row).map((s) => s.label).join(),
      cell: (row) => <span className="inline-flex flex-wrap gap-1.5">{eventStates(row).map((s) => <Badge key={s.value} tone={s.value === "uncovered" ? "warn" : s.value === "now" ? "ok" : "muted"}>{s.label}</Badge>)}</span> },
  ]
  return <div className="space-y-4">
    {error != null && stats !== null && <LoadError compact message={t("admin.resources.stats.loadError")} error={error} onRetry={onRetry} />}
    <div className="grid gap-4 sm:grid-cols-2">
      <KpiTile label={t("admin.resources.stats.testPool")} hint={help} value={stats && formatAmount(stats.TestPool)} loading={loading} empty={!!failed} />
      <KpiTile label={t("admin.resources.stats.testLabsHeld")} hint={help} value={stats && formatAmount(stats.TestLabsHeld)} loading={loading} empty={!!failed} />
    </div>
    <AnalyticsBlock title={t("admin.resources.stats.agents")} hint={help}>
      <DataTable columns={agents} rows={stats?.Agents ?? (stats ? [] : undefined)} rowKey={(row) => row.ID} loading={loading} error={failed} onRetry={onRetry} minHeight={280} ariaLabel={t("admin.resources.stats.agents")}
        search={{ label: t("admin.resources.stats.searchAgent"), text: (row) => row.Name }} emptyMessage={t("admin.resources.stats.noAgents")} errorMessage={t("admin.resources.stats.loadError")} defaultSort={{ field: "agent", direction: "asc" }} />
    </AnalyticsBlock>
    <AnalyticsBlock title={t("admin.resources.stats.events")} hint={help}>
      <DataTable columns={events} rows={stats?.Events ?? (stats ? [] : undefined)} rowKey={(row) => row.ReservationID} loading={loading} error={failed} onRetry={onRetry} minHeight={280} ariaLabel={t("admin.resources.stats.events")}
        search={{ label: t("admin.resources.requests.search"), text: (row) => `${row.EventName} ${row.EventTag}` }} emptyMessage={t("admin.resources.stats.noEvents")} errorMessage={t("admin.resources.stats.loadError")} defaultSort={{ field: "window", direction: "asc" }} />
    </AnalyticsBlock>
    {stats && <AnalyticsBlock title={t("admin.resources.observation.title")}><ObservationFacts observation={stats.Observation ?? null} stale={error != null} /></AnalyticsBlock>}
  </div>
}
