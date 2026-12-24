"use client"

import { useT } from "@/i18n/useT"
import { useCachedState } from "@/lib/pageCache"
import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import { RefreshCw } from "lucide-react"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { useRole } from "@/lib/useRole"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { PageMenu } from "@/components/ui/page-menu"
import { PageTabs, usePageTab } from "@/components/ui/page-tabs"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { Badge } from "@/components/ui/badge"
import { NoAccess } from "@/components/rbac/NoAccess"
import { PageHeader } from "@/components/ui/page-header"
import {
  getCurrentCapacity, getCurrentLabs, getInfrastructureStatus, getInfrastructureSummary,
  type CapacityObservation, type CurrentLab, type InfrastructureStatus, type InfrastructureSummary, type Stand, type TestLab,
} from "@/api/infrastructure"
import { CapacityPanel } from "@/components/infrastructure/CapacityPanel"
import { StandDetailDialog, TestLabDetailDialog } from "@/components/infrastructure/LabDetailDialogs"
import { CurrentState } from "@/components/infrastructure/CurrentState"
import { RefreshIndicator } from "@/components/infrastructure/RefreshIndicator"
import { StandsTab } from "@/components/infrastructure/StandsTab"
import { TestLabsTab } from "@/components/infrastructure/TestLabsTab"
import { formatNumber } from "@/lib/locale"
import { usePolling } from "@/lib/usePolling"
import { t } from "@/i18n/t"

const TABS = ["stands", "testLabs", "current", "capacity"] as const
const NO_KEEP: string[] = []

// One short reason under the chip, only when the chip alone does not say it.
function warningLabel(status: InfrastructureStatus): string | null {
  return status.Warning && !status.Healthy ? t("admin.labs.warning.unhealthy") : null
}

function StateBadge({ good, children }: { good: boolean; children: React.ReactNode }) {
  return <Badge tone={good ? "ok" : "warn"}>{children}</Badge>
}

const dash = (value: number | null | undefined) => value === undefined || value === null ? "—" : formatNumber(value)
const percent = (value: number | null | undefined) => value === undefined || value === null ? "—" : `${formatNumber(value, { maximumFractionDigits: 1 })}%`

/** The KPI strip above the tabs: the figures the dashboard shows, here to read the tabs against. */
function Kpis({ summary }: { summary: InfrastructureSummary | null }) {
  const t = useT()
  const tiles: [string, string][] = [
    [t("admin.dashboard.standsActive"), summary ? dash(summary.Stands.Active + (summary.TestLabs?.Active ?? 0)) : "—"],
    [t("admin.dashboard.standsFailed"), summary ? dash(summary.Stands.Failed) : "—"],
    [t("admin.labs.kpi.testLabs"), summary?.TestLabs ? dash(summary.TestLabs.Active) : "—"],
    [t("admin.dashboard.clusterCpu"), percent(summary?.Capacity?.CPUPercent)],
    [t("admin.dashboard.clusterMemory"), percent(summary?.Capacity?.MemoryPercent)],
  ]
  return <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
    {tiles.map(([label, value]) => <div key={label} className="rounded-lg border border-border bg-card px-4 py-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">{value}</dd></div>)}
  </dl>
}

function LabsPage() {
  const t = useT()
  const { can } = useRole()
  const allowed = can("infrastructure.read")
  const canWrite = can("infrastructure.write")
  const [tab, setTab] = usePageTab(TABS, NO_KEEP)
  // The dashboard links here with ?status=failed.
  const [initialStatus] = useState(() => typeof window === "undefined" ? undefined : new URLSearchParams(window.location.search).get("status") ?? undefined)

  const [status, setStatus] = useCachedState<InfrastructureStatus | null>("labs:status", null)
  const [summary, setSummary] = useCachedState<InfrastructureSummary | null>("labs:summary", null)
  const [current, setCurrent] = useCachedState<CurrentLab[]>("labs:current", [])
  const [capacity, setCapacity] = useCachedState<CapacityObservation[]>("labs:capacity", [])
  const [includeRecent, setIncludeRecent] = useState(false)
  const [error, setError] = useState("")
  const [labsError, setLabsError] = useState("")
  const [capacityError, setCapacityError] = useState("")
  const [causes, setCauses] = useState<{ status?: unknown; labs?: unknown; capacity?: unknown }>({})
  const recentRef = useRef(includeRecent)
  useEffect(() => { recentRef.current = includeRecent })

  const load = useCallback(async () => {
    const [nextStatus, nextSummary, nextLabs, nextCapacity] = await Promise.allSettled([getInfrastructureStatus(), getInfrastructureSummary(), getCurrentLabs(recentRef.current), getCurrentCapacity()])
    if (nextStatus.status === "fulfilled") { setStatus(nextStatus.value); setError("") } else setError("admin.labs.error.status")
    if (nextSummary.status === "fulfilled") setSummary(nextSummary.value)
    if (nextLabs.status === "fulfilled") { setCurrent(nextLabs.value ?? []); setLabsError("") } else setLabsError("admin.labs.error.labs")
    if (nextCapacity.status === "fulfilled") { setCapacity(nextCapacity.value ?? []); setCapacityError("") } else setCapacityError("admin.labs.error.capacity")
    const reason = (result: PromiseSettledResult<unknown>) => result.status === "rejected" ? result.reason : undefined
    setCauses({ status: reason(nextStatus), labs: reason(nextLabs), capacity: reason(nextCapacity) })
  }, [setStatus, setSummary, setCurrent, setCapacity])
  const { updatedAt, refreshing, refresh } = usePolling(load, allowed)
  const first = useRef(true)
  useEffect(() => { if (first.current) { first.current = false; return } void refresh(true) }, [includeRecent, refresh])

  const [detailStand, setDetailStand] = useState<Stand | null>(null)
  const [detailLab, setDetailLab] = useState<TestLab | null>(null)

  const loading = updatedAt === null && !status && !error
  const connected = status?.Available === true
  const retry = () => void refresh(true)

  return <RequirePermission perm="infrastructure.read" fallback={<NoAccess message={t("admin.labs.noAccess")} />}>
    <div className="ib-index">
      {/* Nothing to refresh while the laboratory is not connected: the page keeps polling quietly and switches on its own. */}
      <PageHeader title={t("admin.labs.title")} help={t("admin.labs.subtitle")} onTitleLine="always"
        badge={connected && status ? <HoverTooltip text={warningLabel(status) ?? t("admin.labs.connectionHelp")}><span tabIndex={0}><StateBadge good={status.Healthy}>{t(status.Healthy ? "admin.labs.state.available" : "admin.labs.state.attention")}</StateBadge></span></HoverTooltip> : undefined}
        actions={connected ? <><RefreshIndicator updatedAt={updatedAt} refreshing={refreshing} /><PageMenu items={[{ label: t("admin.labs.refresh"), icon: RefreshCw, onSelect: retry }]} /></> : undefined} />
      {error && status && <LoadError message={t(error)} error={causes.status} compact onRetry={retry} />}
      {loading ? <LoadingArea className="flex-1" label={t("admin.loading")} /> : !status ? error && <LoadError message={t(error)} error={causes.status} onRetry={retry} className="flex-1" /> : !connected ? <EmptyState picture="cards" className="flex-1" message={t("admin.labs.notConnected")} /> : <>
        <Kpis summary={summary} />
        <PageTabs label={t("admin.labs.tabsLabel")} value={tab} onChange={setTab} tabs={[
          { value: "stands", label: t("admin.labs.tab.stands"), content: <StandsTab canWrite={canWrite} initialStatus={initialStatus} onDetails={setDetailStand} /> },
          { value: "testLabs", label: t("admin.labs.tab.testLabs"), content: <TestLabsTab canWrite={canWrite} onDetails={setDetailLab} /> },
          { value: "current", label: t("admin.labs.tab.current"), content: <CurrentState rows={current} includeRecent={includeRecent} onIncludeRecent={setIncludeRecent} loadError={labsError && t(labsError)} errorCause={causes.labs} onRetry={retry} /> },
          { value: "capacity", label: t("admin.labs.tab.capacity"), content: <CapacityPanel rows={capacity} agents={status.Agents} loadError={capacityError && t(capacityError)} errorCause={causes.capacity} onRetry={retry} /> },
        ]} />
      </>}
      <StandDetailDialog stand={detailStand} canWrite={canWrite} onClose={() => setDetailStand(null)} />
      <TestLabDetailDialog lab={detailLab} canWrite={canWrite} onClose={() => setDetailLab(null)} />
    </div>
  </RequirePermission>
}

export default function Page() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><LabsPage /></Suspense>
}
