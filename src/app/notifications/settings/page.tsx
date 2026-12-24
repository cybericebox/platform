"use client"
import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { NoAccess } from "@/components/rbac/NoAccess"
import { PageHeader } from "@/components/ui/page-header"
import { LoadingArea } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { GlobalSettingsTab } from "@/components/notifications/GlobalSettingsTab"
import { SignalDefaultsSection } from "@/components/notifications/SignalDefaultsSection"
import { useUrlState } from "@/lib/useUrlState"

const PANEL = "flex min-h-0 flex-1 flex-col !pt-3 data-[state=inactive]:hidden"

function NotificationSettings() {
  const t = useT()
  const [url, setUrl] = useUrlState({ tab: "platform" })
  return <div className="ib-index">
    <PageHeader title={t("admin.notif.settings.title")} />
    <Tabs value={url.tab === "events" ? "events" : "platform"} onValueChange={(tab) => setUrl({ tab })} className="flex min-h-0 flex-1 flex-col">
      <TabsList aria-label={t("admin.notif.settings.title")}>
        <TabsTrigger value="platform">{t("admin.notif.settings.tabPlatform")}</TabsTrigger>
        <TabsTrigger value="events">{t("admin.notif.settings.tabEvents")}</TabsTrigger>
      </TabsList>
      <TabsContent value="platform" className={PANEL}><GlobalSettingsTab /></TabsContent>
      <TabsContent value="events" className={PANEL}><SignalDefaultsSection /></TabsContent>
    </Tabs>
  </div>
}

export default function Page() {
  const t = useT()
  return (
    <RequirePermission
      perm="notifications.settings.read"
      fallback={<NoAccess />}
    >
      <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><NotificationSettings /></Suspense>
    </RequirePermission>
  )
}
