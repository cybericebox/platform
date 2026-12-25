"use client"

import { useT } from "@/i18n/useT"
import { NoAccess } from "@/components/rbac/NoAccess"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { SectionPage } from "@/components/analytics"
import { TasksAnalytics } from "@/components/analytics/tasks/TasksAnalytics"

function TasksAnalyticsPage() {
  const t = useT()
  return <SectionPage title={t("admin.platformAnalytics.tasks.title")} subtitle={t("admin.platformAnalytics.tasks.subtitle")} autoRefresh="off">
    <TasksAnalytics />
  </SectionPage>
}

export default function Page() {
  return <RequirePermission perm="analytics.read" fallback={<NoAccess />}><TasksAnalyticsPage /></RequirePermission>
}
