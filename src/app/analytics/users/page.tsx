"use client"

import { useT } from "@/i18n/useT"
import { NoAccess } from "@/components/rbac/NoAccess"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { SectionPage } from "@/components/analytics"
import { UsersAnalytics } from "@/components/analytics/users/UsersAnalytics"

function UsersAnalyticsPage() {
  const t = useT()
  return <SectionPage title={t("admin.platformAnalytics.users.title")} subtitle={t("admin.platformAnalytics.users.subtitle")} autoRefresh="off">
    <UsersAnalytics />
  </SectionPage>
}

export default function Page() {
  return <RequirePermission perm="analytics.read" fallback={<NoAccess />}><UsersAnalyticsPage /></RequirePermission>
}
