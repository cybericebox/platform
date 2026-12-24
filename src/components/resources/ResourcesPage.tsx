"use client"

import { useT } from "@/i18n/useT"
import { useCallback, useState } from "react"
import { listEventsIndex } from "@/api/events/catalog"
import { getStats, type Reservation } from "@/api/resourceCalendar"
import { PageHeader } from "@/components/ui/page-header"
import { useUrlState } from "@/lib/useUrlState"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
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

const TABS = ["timeline", "stats", "needs", "requests", "alarms", "settings"]

type Target = { eventID: string; name: string }

function Count({ value }: { value: number }) {
  return value > 0 ? <Badge tone="warn" size="sm" className="ml-1.5 tabular-nums">{value}</Badge> : null
}

export function ResourcesPage() {
  const t = useT()
  const { can } = useRole()
  const canWrite = can("infrastructure.write")
  const [url, setUrl] = useUrlState({ tab: "timeline" })
  const tab = TABS.includes(url.tab) ? url.tab : "timeline"
  const setTab = (value: string) => setUrl({ tab: value })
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

  return <div className="space-y-5">
    <PageHeader title={t("admin.nav.resources")} help={t("admin.resources.subtitle")} />
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList aria-label={t("admin.resources.tabsLabel")}>
        <TabsTrigger value="timeline">{t("admin.resources.tabs.timeline")}</TabsTrigger>
        <TabsTrigger value="stats">{t("admin.resources.tabs.stats")}</TabsTrigger>
        <TabsTrigger value="needs">{t("admin.resources.tabs.needs")}<Count value={needingTotal} /></TabsTrigger>
        <TabsTrigger value="requests">{t("admin.resources.tabs.requests")}<Count value={stats.data?.PendingChangeRequests ?? 0} /></TabsTrigger>
        <TabsTrigger value="alarms">{t("admin.resources.tabs.alarms")}<Count value={stats.data?.OpenAlarms ?? 0} /></TabsTrigger>
        <TabsTrigger value="settings">{t("admin.resources.tabs.settings")}</TabsTrigger>
      </TabsList>
      <TabsContent value="timeline" className="mt-5"><TimelineTab canWrite={canWrite} version={version} onEdit={setEditing} onReplan={setReplanning} onCancel={setCancelling} /></TabsContent>
      <TabsContent value="stats" className="mt-5"><StatsTab stats={stats.data} error={stats.error} onRetry={() => void stats.refresh(true)} /></TabsContent>
      <TabsContent value="needs" className="mt-5"><NeedsReservationTab events={needing} error={allEvents.error ?? stats.error} onRetry={() => { void allEvents.refresh(true); void stats.refresh(true) }}
        canRead={can("infrastructure.read")} onEdit={setEditing} /></TabsContent>
      <TabsContent value="requests" className="mt-5"><ChangeRequestsTab canWrite={canWrite} version={version} onDecided={changed} /></TabsContent>
      <TabsContent value="alarms" className="mt-5"><AlarmsTab canWrite={canWrite} version={version} onChanged={changed} /></TabsContent>
      <TabsContent value="settings" className="mt-5"><SettingsTab canWrite={canWrite} onSaved={changed} /></TabsContent>
    </Tabs>
    <ReservationEditor target={editing} canWrite={canWrite} onClose={() => setEditing(null)} onSaved={(close) => { if (close) setEditing(null); changed() }}
      onCancelReservation={(target) => { setEditing(null); setCancelling(target) }} />
    <CancelReservationDialog target={cancelling} onCancel={() => setCancelling(null)} onDone={() => { setCancelling(null); changed() }} />
    <ReplanDialog target={replanning} onCancel={() => setReplanning(null)} onDone={() => { setReplanning(null); changed() }} />
  </div>
}
