"use client"

import { useT } from "@/i18n/useT"
import { NoAccess } from "@/components/rbac/NoAccess"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { SectionPage } from "@/components/analytics"
import { EventsAnalytics } from "@/components/analytics/events/EventsAnalytics"

function EventsAnalyticsPage() {
  const t = useT()
  return <SectionPage title={t("admin.platformAnalytics.events.title")} subtitle={t("admin.platformAnalytics.events.subtitle")} autoRefresh="off">
    <EventsAnalytics />
  </SectionPage>
}

export default function Page() {
  return <RequirePermission perm="analytics.read" fallback={<NoAccess />}><EventsAnalyticsPage /></RequirePermission>
}
