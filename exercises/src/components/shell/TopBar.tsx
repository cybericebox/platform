"use client"
import { useT } from "@/i18n/useT"
import { usePathname, useSelectedLayoutSegment } from "next/navigation"
import type { Ref } from "react"
import { Menu } from "lucide-react"
import { Wordmark } from "@/components/brand/Wordmark"
import { RunningTestsMenu } from "./RunningTestsMenu"
import { ShellAccount } from "./ShellAccount"

/**
 * The bar of a screen without the side menu: a phone, or `bare` (no access), where the logo stands in the place of the
 * menu button and the section. On a wide screen the side menu carries the bell and the account.
 */
export function TopBar({ bare, onMenuClick, menuButtonRef }: { bare?: boolean; onMenuClick?: () => void; menuButtonRef?: Ref<HTMLButtonElement> }) {
  const t = useT()
  const pathname = usePathname()
  // the 404 page belongs to no section: the bar carries the name of the site there
  const lost = useSelectedLayoutSegment() === "/_not-found"
  const section = lost ? "app.brand" : pathname.startsWith("/proposals") ? "exercises.nav.proposals" : pathname.startsWith("/guide") ? "exercises.guide.section" : pathname.startsWith("/cyber-brain") ? "exercises.nav.assistant" : "exercises.nav.catalog"
  return (
    <header className="ib-topbar sticky top-0 z-(--ib-z-header) justify-between max-md:px-4!">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {bare ? <Wordmark /> : <>
          <button ref={menuButtonRef} type="button" aria-label={t("exercises.shell.openMenu")} onClick={onMenuClick} className="ib-hit shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent md:hidden"><Menu className="h-5 w-5" /></button>
          <span className="truncate text-sm font-semibold text-foreground">{t(section)}</span>
        </>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {!bare && <RunningTestsMenu />}
        <ShellAccount place="bar" />
      </div>
    </header>
  )
}
