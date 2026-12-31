"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { NoAccess } from "@/components/rbac/NoAccess"
import { LoadingArea } from "@/components/ui/spinner"
import { useT } from "@/i18n/useT"
import { useAccess } from "@/lib/access"
import { gateOf, verdict } from "@/lib/pageGates"
import { needSecondFactor } from "@/lib/secondFactorNeeded"
import { useRole } from "@/lib/useRole"

/** The one door of the pages: the right is checked first, and a closed page is not mounted, so it asks for nothing. */
export function PageGate({ children }: { children: React.ReactNode }) {
  const t = useT()
  const pathname = usePathname()
  const access = useAccess()
  const { can } = useRole()
  const gate = gateOf(pathname)
  const may = gate ? verdict(gate.needs, access, can) : "open"
  // The same window a refused request would open, without the request.
  useEffect(() => { if (may === "sleeping") needSecondFactor() }, [may, pathname])
  if (may === "open") return <>{children}</>
  if (may === "loading") return <LoadingArea className="h-full" label={t("admin.loading")} />
  return <NoAccess message={may === "sleeping" ? t("admin.noAccess.secondFactor") : gate?.message ? t(gate.message) : undefined} />
}
