"use client"

import { useT } from "@/i18n/useT"
import { useCachedState } from "@/lib/pageCache"
import { Suspense, useCallback, useState } from "react"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { useRole } from "@/lib/useRole"
import Link from "next/link"
import { useMayOpen } from "@/components/shell/useMayOpen"
import { agentDisplayName } from "@/lib/infrastructureMonitoring"
import { PageTabs, usePageTab } from "@/components/ui/page-tabs"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { NoAccess } from "@/components/rbac/NoAccess"
import { PageHeader } from "@/components/ui/page-header"
import { getInfrastructureStatus, type InfrastructureStatus, type Stand, type TestLab } from "@/api/infrastructure"
import { StandDetailDialog, TestLabDetailDialog } from "@/components/infrastructure/LabDetailDialogs"
import { DetailsSplit } from "@ui/page/Details"
import { LiveSign } from "@ui/live/LiveSign"
import { StandsTab } from "@/components/infrastructure/StandsTab"
import { TestLabsTab } from "@/components/infrastructure/TestLabsTab"
import { usePolling } from "@/lib/usePolling"

const TABS = ["stands", "testLabs"] as const
const NO_KEEP: string[] = []

/** Said only when something does not answer, in words a person understands; a laboratory that works says nothing. */
function LabWarning({ status }: { status: InfrastructureStatus }) {
  const t = useT()
  const mayOpen = useMayOpen()
  if (status.Healthy) return null
  const silent = status.Agents.filter((agent) => agent.Configured && !agent.Healthy).map((agent) => `«${agentDisplayName(agent)}»`)
  const text = silent.length === 0 ? t("admin.labs.stale.all") : t(silent.length === 1 ? "admin.labs.stale.one" : "admin.labs.stale.many", { names: silent.join(", ") })
  return <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-[var(--ib-warn-bg)] px-3 py-2 text-sm text-[var(--ib-warn)]">
    <span className="min-w-0 break-words">{text}</span>
    {mayOpen("/laboratory/clusters") && <Link href="/laboratory/clusters" className="font-medium underline">{t("admin.nav.clusters")}</Link>}
  </p>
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
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [freshAt, setFreshAt] = useState(0)
  const load = useCallback(async () => {
    try { setStatus(await getInfrastructureStatus()); setError(null); setFreshAt(Date.now()) } catch (cause) { setError({ cause }) }
  }, [setStatus])
  const { updatedAt, refresh } = usePolling(load, allowed)

  const [detailStand, setDetailStand] = useState<Stand | null>(null)
  const [detailLab, setDetailLab] = useState<TestLab | null>(null)

  const loading = updatedAt === null && !status && !error
  const connected = status?.Available === true
  const retry = () => void refresh(true)

  return <RequirePermission perm="infrastructure.read" fallback={<NoAccess message={t("admin.labs.noAccess")} />}>
    <div className="ib-index">
      {/* No live sign while the laboratory is not connected: the page keeps polling quietly and switches on its own. */}
      <PageHeader title={t("admin.labs.title")} onTitleLine="always"
        actions={connected ? <LiveSign updatedAt={freshAt} offline={!!error} /> : undefined} />
      {connected && status && <LabWarning status={status} />}
      {error && status && <LoadError message={t("admin.labs.error.status")} error={error.cause} compact onRetry={retry} />}
      {loading ? <LoadingArea className="flex-1" label={t("admin.loading")} /> : !status ? error && <LoadError message={t("admin.labs.error.status")} error={error.cause} onRetry={retry} className="flex-1" /> : !connected ? <EmptyState picture="labs" className="flex-1" message={t("admin.labs.notConnected")} /> :
        <DetailsSplit details={detailStand ? <StandDetailDialog stand={detailStand} canWrite={canWrite} onClose={() => setDetailStand(null)} />
          : detailLab ? <TestLabDetailDialog lab={detailLab} canWrite={canWrite} onClose={() => setDetailLab(null)} /> : null}>
        <PageTabs label={t("admin.labs.tabsLabel")} value={tab} onChange={(next) => { setDetailStand(null); setDetailLab(null); setTab(next) }} tabs={[
          { value: "stands", label: t("admin.labs.tab.stands"), content: <StandsTab canWrite={canWrite} initialStatus={initialStatus} onDetails={(stand) => { setDetailLab(null); setDetailStand(stand) }} /> },
          { value: "testLabs", label: t("admin.labs.tab.testLabs"), content: <TestLabsTab canWrite={canWrite} onDetails={(lab) => { setDetailStand(null); setDetailLab(lab) }} /> },
        ]} />
        </DetailsSplit>}
    </div>
  </RequirePermission>
}

export default function Page() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><LabsPage /></Suspense>
}
