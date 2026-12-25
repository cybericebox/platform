"use client"

import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { ELEVATION_READ_PERM } from "@/api/elevations"
import { NoAccess } from "@/components/rbac/NoAccess"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { ElevationDetail } from "@/components/elevations/ElevationDetail"
import { LoadingArea } from "@/components/ui/spinner"

function Detail() {
  const id = useSearchParams().get("id") ?? ""
  return <ElevationDetail key={id} id={id} />
}

export default function Page() {
  const t = useT()
  return <RequirePermission perm={ELEVATION_READ_PERM} fallback={<NoAccess message={t("admin.elevations.noAccess")} />}>
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Detail /></Suspense>
  </RequirePermission>
}
