"use client"

import type { ReactNode } from "react"
import { useT } from "@/i18n/useT"
import { NoAccess } from "@/components/rbac/NoAccess"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { PageHeader } from "@/components/ui/page-header"
import { SettingsTabs } from "./SettingsTabs"

/** One page of "Settings": the title and the tabs stay, the cards of the tab scroll under them. */
export function SettingsPage({ children }: { children: ReactNode }) {
  const t = useT()
  return <RequirePermission perm="platform.settings.read" fallback={<NoAccess message={t("admin.settings.noAccess")} />}>
    <div className="ib-index">
      <PageHeader title={t("admin.nav.settings")} />
      <SettingsTabs />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-1 [&>*]:shrink-0">{children}</div>
    </div>
  </RequirePermission>
}
