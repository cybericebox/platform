"use client"

import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { NoAccess } from "@/components/rbac/NoAccess"
import { ResourcesPage } from "@/components/resources/ResourcesPage"
import { LoadingArea } from "@/components/ui/spinner"

export default function Page() {
  const t = useT()
  return <RequirePermission perm="infrastructure.read" fallback={<NoAccess message={t("admin.labs.noAccess")} />}>
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><ResourcesPage /></Suspense>
  </RequirePermission>
}
