"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { usePathname } from "next/navigation"
import { useT } from "@/i18n/useT"
import { NoAccess } from "@/components/rbac/NoAccess"
import { PageHeader } from "@/components/ui/page-header"
import { LoadingArea } from "@/components/ui/spinner"
import { useRole } from "@/lib/useRole"
import { routeTitleKey } from "@/components/shell/routeTitles"
import { CardPendingContext } from "./cardPending"

const DEFAULT_PERM = ["platform.settings.read"] as const

/**
 * One settings page (its own item of the side menu): the title stays, its cards scroll under it and save themselves
 * one by one. The cards are shown together, when all of them have their data, so nothing on the page jumps.
 */
export function SettingsPage({ children, perm = DEFAULT_PERM }: { children: ReactNode; /** Any of them opens the page. */ perm?: readonly string[] }) {
  const t = useT()
  const pathname = usePathname() ?? ""
  const { can } = useRole()
  const waiting = useRef(new Set<string>())
  const [changed, setChanged] = useState(0)
  // Once shown the page stays: a later reload of one card shows its own loader.
  const [shown, setShown] = useState(false)
  const tell = useCallback((id: string, pending: boolean) => {
    if (pending) waiting.current.add(id)
    else waiting.current.delete(id)
    setChanged((n) => n + 1)
  }, [])
  useEffect(() => { if (waiting.current.size === 0) setShown(true) }, [changed])

  if (!perm.some(can)) return <NoAccess message={t("admin.settings.noAccess")} />

  return (
    <div className="ib-index">
      <PageHeader title={t(routeTitleKey(pathname) ?? "admin.nav.section.settings")} onTitleLine="always" />
      <CardPendingContext.Provider value={tell}>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {!shown && <LoadingArea className="absolute inset-0" label={t("admin.loading")} />}
          <div data-settings-cards className={`flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-1 [&>*]:shrink-0${shown ? "" : " invisible"}`}>{children}</div>
        </div>
      </CardPendingContext.Provider>
    </div>
  )
}
