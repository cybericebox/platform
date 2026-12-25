"use client"

import { useT } from "@/i18n/useT"
import { useCallback, useState } from "react"
import { RefreshCw } from "lucide-react"
import { listEventsIndex } from "@/api/events/catalog"
import { getStats, recheckNow, type Reservation } from "@/api/resourceCalendar"
import { Badge } from "@/components/ui/badge"
import { PageHeader } from "@/components/ui/page-header"
import { PageMenu } from "@/components/ui/page-menu"
import { PageTabs, usePageTab } from "@/components/ui/page-tabs"
import { toast } from "@/components/ui/toast"
import { toastApiError } from "@/components/ui/toastApiError"
import { useRole } from "@/lib/useRole"
import { AlarmsTab } from "./AlarmsTab"
import { ChangeRequestsTab } from "./ChangeRequestsTab"
import { CancelReservationDialog, ReplanDialog } from "./ReservationDialogs"
import { NeedsReservationTab } from "./NeedsReservationTab"
import { ReservationEditor } from "./ReservationEditor"
import { SettingsTab } from "./SettingsTab"
import { StatsTab } from "./StatsTab"
import { TimelineTab } from "./TimelineTab"
import { useCalendarResource } from "./resourceView"

const TABS = ["timeline", "stats", "needs", "requests", "alarms", "settings"] as const
const KEEP: readonly string[] = []

type Target = { eventID: string; name: string }

function Count({ value }: { value: number }) {
  return value > 0 ? <Badge tone="warn" size="sm" className="ml-1.5 tabular-nums">{value}</Badge> : null
}

export function ResourcesPage() {
  const t = useT()
  const { can } = useRole()
  const canWrite = can("infrastructure.write")
  const [tab, setTab] = usePageTab(TABS, KEEP)
  // Bumped after any change, so every open tab reloads.
  const [version, setVersion] = useState(0)
  const stats = useCalendarResource("stats", getStats, true, String(version))
  // The server lists the events that need a reservation (no cap of 200 events); the badge counts them all.
  const allEvents = useCalendarResource("events", () => listEventsIndex({ search: "", bag: {}, page: 1, pageSize: 100, sortBy: "start", sortDir: "asc", needsReservation: true }), true, String(version))
  const needing = allEvents.data?.Items ?? null
  const needingTotal = allEvents.data?.Total ?? 0
  const [editing, setEditing] = useState<Target | null>(null)
  const [cancelling, setCancelling] = useState<Target | null>(null)
  const [replanning, setReplanning] = useState<Reservation | null>(null)
  const changed = useCallback(() => setVersion((value) => value + 1), [])

  async function recheck() {
    try {
      await recheckNow()
      toast.success(t("admin.resources.alarms.rechecked"))
      changed()
    } catch (err) { toastApiError(err, () => void recheck()) }
  }

  return <div className="ib-index">
    <PageHeader onTitleLine="always" title={t("admin.nav.resources")} help={t("admin.resources.subtitle")}
      actions={canWrite && <PageMenu items={[{ label: t("admin.resources.alarms.recheck"), icon: RefreshCw, onSelect: () => void recheck() }]} />} />
    <PageTabs value={tab} onChange={setTab} label={t("admin.resources.tabsLabel")} tabs={[
      { value: "timeline", label: t("admin.resources.tabs.timeline"), content: <TimelineTab canWrite={canWrite} version={version} onEdit={setEditing} onReplan={setReplanning} onCancel={setCancelling} /> },
      { value: "stats", label: t("admin.resources.tabs.stats"), content: <StatsTab stats={stats.data} error={stats.error} onRetry={() => void stats.refresh(true)} /> },
      { value: "needs", label: t("admin.resources.tabs.needs"), badge: <Count value={needingTotal} />, content: <NeedsReservationTab events={needing} error={allEvents.error ?? stats.error} onRetry={() => { void allEvents.refresh(true); void stats.refresh(true) }} canRead={can("infrastructure.read")} onEdit={setEditing} /> },
      { value: "requests", label: t("admin.resources.tabs.requests"), badge: <Count value={stats.data?.PendingChangeRequests ?? 0} />, content: <ChangeRequestsTab canWrite={canWrite} version={version} onDecided={changed} /> },
      { value: "alarms", label: t("admin.resources.tabs.alarms"), badge: <Count value={stats.data?.OpenAlarms ?? 0} />, content: <AlarmsTab canWrite={canWrite} version={version} onChanged={changed} /> },
      { value: "settings", label: t("admin.resources.tabs.settings"), content: <SettingsTab canWrite={canWrite} onSaved={changed} /> },
    ]} />
    <ReservationEditor target={editing} canWrite={canWrite} onClose={() => setEditing(null)} onSaved={(close) => { if (close) setEditing(null); changed() }}
      onCancelReservation={(target) => { setEditing(null); setCancelling(target) }} />
    <CancelReservationDialog target={cancelling} onCancel={() => setCancelling(null)} onDone={() => { setCancelling(null); changed() }} />
    <ReplanDialog target={replanning} onCancel={() => setReplanning(null)} onDone={() => { setReplanning(null); changed() }} />
  </div>
}
