"use client"

import { usePathname } from "next/navigation"
import { NoAccess } from "@/components/rbac/NoAccess"
import { Button } from "@/components/ui/button"
import { LoadingArea } from "@/components/ui/spinner"
import { useT } from "@/i18n/useT"
import { useAccess } from "@/lib/access"
import { gateOf, verdict } from "@/lib/pageGates"
import { idOrigin } from "@/lib/origins"
import { openSecurity } from "@/lib/secondFactorNeeded"
import { useRole } from "@/lib/useRole"

/** The one door of the pages: the right is checked first, and a closed page is not mounted, so it asks for nothing. */
export function PageGate({ children }: { children: React.ReactNode }) {
  const t = useT()
  const pathname = usePathname()
  const access = useAccess()
  const { can } = useRole()
  const gate = gateOf(pathname)
  const may = gate ? verdict(gate.needs, access, can) : "open"
  if (may === "open") return <>{children}</>
  if (may === "loading") return <LoadingArea className="h-full" label={t("admin.loading")} />
  // The page says it itself, with the way there; the window is for a refused action.
  if (may === "sleeping") return <NoAccess message={t("admin.noAccess.secondFactor")} action={<Button onClick={() => openSecurity(idOrigin)}>{t("stepUp.factor.open")}</Button>} />
  return <NoAccess message={gate?.message ? t(gate.message) : undefined} />
}
