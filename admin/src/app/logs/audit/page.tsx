"use client"

import Link from "next/link"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { useT } from "@/i18n/useT"
import { AuditLogPage } from "@/components/audit/AuditLogPage"
import { Journal } from "@/components/access/Journal"
import { NoAccess } from "@/components/rbac/NoAccess"
import { LoadingArea } from "@/components/ui/spinner"
import { useAccess } from "@/lib/access"
import { useRole } from "@/lib/useRole"

/** The one audit log of the platform, in two slices: everything, and who was given what. */
function Audit() {
  const t = useT()
  const tab = useSearchParams()?.get("tab")
  const all = useRole().can("platform.audit.read")
  const { has, status } = useAccess()
  const access = has("audit.view")
  if (!all && !access) return status === "loading" ? <LoadingArea className="h-full" label={t("admin.loading")} /> : <NoAccess message={t("admin.audit.noAccess")} />
  const shown = access && (tab === "access" || !all) ? "access" : "all"
  const slices = all && access ? <nav aria-label={t("admin.audit.slices")} className="ib-tabs ib-tabs--page min-w-0 max-w-full">
    <Link href="/logs/audit" aria-current={shown === "all" ? "page" : undefined}>{t("admin.audit.slice.all")}</Link>
    <Link href="/logs/audit?tab=access" aria-current={shown === "access" ? "page" : undefined}>{t("admin.audit.slice.access")}</Link>
  </nav> : null
  return shown === "access" ? <Journal slices={slices} /> : <AuditLogPage slices={slices} />
}

export default function Page() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Audit /></Suspense>
}
