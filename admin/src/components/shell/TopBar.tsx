"use client"
import { useT } from "@/i18n/useT"
import { Wordmark } from "@/components/brand/Wordmark"
import { Menu, X } from "lucide-react"
import { Breadcrumbs, type Crumb } from "@ui/controls/breadcrumbs"
import { ShellAccount } from "./ShellAccount"

// The bar of a screen without the side menu: a phone, or an account that may not open the panel. On a wide screen the bell
// and the account live at the bottom of the side menu and there is no bar. It shows the path to the page, never the page's
// title or buttons: those live in PageHeader.
// On a phone the menu button opens the menu under the bar and, while it is open, shows «×» (the menu closes on any tap
// outside it, this button included).
// brand: a screen without the side menu shows the logo link where the menu button and the path stand.
export function TopBar({ crumbs = [], onMenuClick, menuOpen = false, brand = false, menuRef, ref }: { crumbs?: readonly Crumb[]; onMenuClick?: () => void; menuOpen?: boolean; brand?: boolean; menuRef?: React.Ref<HTMLButtonElement>; ref?: React.Ref<HTMLElement> }) {
  const t = useT()
  return (
    <header ref={ref} className="ib-topbar sticky top-0 z-40 justify-between max-md:px-4!">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {brand ? <Wordmark size="sm" /> : <button ref={menuRef} type="button" aria-label={t(menuOpen ? "admin.shell.closeMenu" : "admin.shell.openMenu")} aria-expanded={menuOpen} onClick={onMenuClick} className="admin-tap shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent md:hidden">{menuOpen ? <X aria-hidden="true" className="h-5 w-5" /> : <Menu aria-hidden="true" className="h-5 w-5" />}</button>}
        <Breadcrumbs items={crumbs} className="min-w-0" />
      </div>
      <div className="flex shrink-0 items-center gap-3"><ShellAccount place="bar" /></div>
    </header>
  )
}
