"use client"

import { useT } from "@/i18n/useT"
import { NoAccess } from "@/components/rbac/NoAccess"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { CsvExportButton, SectionPage } from "@/components/analytics"
import { OverviewAnalytics } from "@/components/analytics/overview/OverviewAnalytics"

function OverviewAnalyticsPage() {
  const t = useT()
  return <SectionPage title={t("admin.platformAnalytics.overview.title")} subtitle={t("admin.platformAnalytics.overview.subtitle")} autoRefresh="off" actions={<CsvExportButton section="overview" table="summary" />}>
    <OverviewAnalytics />
  </SectionPage>
}

export default function Page() {
  return <RequirePermission perm="analytics.read" fallback={<NoAccess />}><OverviewAnalyticsPage /></RequirePermission>
}
