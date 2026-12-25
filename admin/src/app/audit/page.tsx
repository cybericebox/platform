"use client"

import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { AuditLogPage } from "@/components/audit/AuditLogPage"
import { NoAccess } from "@/components/rbac/NoAccess"
import { LoadingArea } from "@/components/ui/spinner"

export default function Page() {
  const t = useT()
  return <RequirePermission perm="platform.audit.read" fallback={<NoAccess message={t("admin.audit.noAccess")} />}>
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><AuditLogPage /></Suspense>
  </RequirePermission>
}
