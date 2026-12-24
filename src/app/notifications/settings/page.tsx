"use client"
import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { NoAccess } from "@/components/rbac/NoAccess"
import { PageHeader } from "@/components/ui/page-header"
import { PageTabs, usePageTab } from "@/components/ui/page-tabs"
import { LoadingArea } from "@/components/ui/spinner"
import { GlobalSettingsTab } from "@/components/notifications/GlobalSettingsTab"
import { SignalDefaultsSection } from "@/components/notifications/SignalDefaultsSection"

const TABS = ["platform", "events"] as const
const KEEP: readonly string[] = []

function NotificationSettings() {
  const t = useT()
  const [tab, setTab] = usePageTab(TABS, KEEP)
  return <div className="ib-index">
    <PageHeader title={t("admin.notif.settings.title")} />
    <PageTabs value={tab} onChange={setTab} label={t("admin.notif.settings.title")} tabs={[
      { value: "platform", label: t("admin.notif.settings.tabPlatform"), content: <GlobalSettingsTab /> },
      { value: "events", label: t("admin.notif.settings.tabEvents"), content: <SignalDefaultsSection /> },
    ]} />
  </div>
}

export default function Page() {
  const t = useT()
  return <RequirePermission perm="notifications.settings.read" fallback={<NoAccess />}>
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><NotificationSettings /></Suspense>
  </RequirePermission>
}
