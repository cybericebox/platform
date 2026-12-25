"use client"

import { useT } from "@/i18n/useT"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { NoAccess } from "@/components/rbac/NoAccess"
import { AgentsPage } from "@/components/agents/AgentsPage"

export default function Page() {
  const t = useT()
  return <RequirePermission perm="infrastructure.read" fallback={<NoAccess message={t("admin.labs.noAccess")} />}><AgentsPage /></RequirePermission>
}
