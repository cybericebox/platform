"use client"
import { useT } from "@/i18n/useT"
import { usePendingRequests } from "@/lib/usePendingRequests"
import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { Puzzle } from "lucide-react"
import { BRAND_HEAD, BRAND_TAIL } from "@/i18n/brand"
import { SideMenu, type SideGroup, type SideItem } from "@ui/side-menu/SideMenu"
import { STORAGE_SIDE_COLLAPSED } from "@/lib/storageKeys"
import { ShellAccount } from "./ShellAccount"
import { Logo } from "@/components/brand/Logo"
import { useRole } from "@/lib/useRole"
import { useAccess } from "@/lib/access"
import { verdict } from "@/lib/pageGates"
import { ELEVATION_READ_PERM } from "@/lib/elevationPermission"
import { exercisesOrigin } from "@/lib/origins"
import { withReturnTo } from "@/components/user-menus/accountLinks"
import { readEventReturn, type EventReturn } from "@/lib/returnOrigin"
import { ENTRIES, ITEMS, type Child, type Entry, type Group, type Item } from "./menu"

const CATALOG: Item = { href: exercisesOrigin, label: "admin.nav.exercises", icon: Puzzle, perm: "exercises.read", external: true }

const GROUPS = ENTRIES.filter((entry): entry is Group => !("single" in entry))

// usePathname ends with a slash (trailingSlash export), the hrefs do not.
const isActive = (pathname: string, href: string, exact?: boolean) => {
  const here = pathname.replace(/\/$/, "") || "/"
  return here === href || (!exact && here.startsWith(href + "/"))
}

/** The sidebar group of a page ("Users and access"), for the path in the top bar; null for a page outside the groups. */
export function navGroupLabel(pathname: string): string | null {
  return GROUPS.find((group) => group.children.some((child) => isActive(pathname, child.href) || (!!child.also && isActive(pathname, child.also))))?.label ?? null
}

// account: the bell and the account menu stand at the bottom (a wide screen; on a phone they are in the top bar).
export function Sidebar({ onNavigate, onClose, account = false }: { onNavigate?: () => void; onClose?: () => void; account?: boolean }) {
  const t = useT()
  const pathname = usePathname()
  const { can } = useRole()
  const allowed = (perm?: string | string[]) => !perm || (Array.isArray(perm) ? perm.some(can) : can(perm))

  const access = useAccess()
  const { has } = access
  const shown = (child: Child) => child.either ? has(child.right!) || allowed(child.perm) : child.right ? has(child.right) : allowed(child.perm)
  const current = (child: Child) => isActive(pathname, child.href, child.exact) || (!!child.also && isActive(pathname, child.also))
  const items = [...ITEMS, CATALOG].filter((item) => allowed(item.perm))
  const entries = ENTRIES.flatMap((entry): Entry[] => {
    if ("single" in entry) return shown(entry.single) ? [entry] : []
    const children = entry.children.filter(shown)
    return children.length ? [{ ...entry, children }] : []
  })

  // Looked up among all items: the rights arrive after the menu, and the group of the page is open when its item appears.
  const activeGroupID = GROUPS.find((group) => group.children.some(current))?.id ?? null
  const hasElevations = entries.some((entry) => !("single" in entry) && entry.children.some((child) => child.href === "/laboratory/requests"))
  // Counted only when the right is awake: otherwise the server would refuse.
  const mayDecide = verdict([{ right: "module.elevation.decide", perm: ELEVATION_READ_PERM }, { right: "infra.operate", perm: "infrastructure.write" }], access, can) === "open"
  const pendingElevations = usePendingRequests(hasElevations && mayDecide)

  // Set when the user came from an event's /manage (a validated `?from=`, kept for the session).
  const [origin, setOrigin] = useState<EventReturn | null>(null)
  useEffect(() => {
    let storage: Storage | null = null
    try { storage = window.sessionStorage } catch { /* Blocked storage: only the address counts. */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only state, unknown on the server
    setOrigin(readEventReturn(window.location.search ?? "", storage))
  }, [])

  const returnTo = typeof window !== "undefined" ? window.location.href : ""
  const top: SideItem[] = items.map((item) => ({
    href: item.external ? withReturnTo(item.href, returnTo) : item.href,
    label: t(item.label),
    icon: item.icon,
    external: item.external,
    newTab: item.external ? t("ui.link.newTab") : undefined,
    dividerAfter: item.dividerAfter,
    current: !item.external && isActive(pathname, item.href),
  }))
  const row = (child: Child): SideItem => ({
    href: child.href,
    label: t(child.label),
    icon: child.icon,
    dividerBefore: child.divider,
    current: current(child),
    trail: child.href === "/laboratory/requests" && pendingElevations > 0 && <span className="ib-admin-side__count" aria-label={t("admin.nav.elevations.pending", { count: pendingElevations })}>{pendingElevations}</span>,
  })
  const sections: (SideGroup | SideItem)[] = entries.map((entry) => "single" in entry ? row(entry.single) : { id: entry.id, label: t(entry.label), icon: entry.icon, items: entry.children.map(row) })

  return (
    <SideMenu
      className="h-full w-[var(--ib-admin-side-w)] shrink-0 bg-[var(--ib-brand)] text-[var(--ib-on-brand)]"
      ariaLabel={t("admin.shell.title")}
      navLabel={t("admin.shell.navLabel")}
      head={<>
        <Logo size={32} />
        <div className="ib-admin-side__title">
          <b className="truncate">{BRAND_HEAD}<span className="text-[var(--ib-ice-on-brand)]">ICE</span>{BRAND_TAIL}</b>
          <small>{t("admin.shell.title")}</small>
        </div>
      </>}
      items={top}
      groups={sections}
      activeGroupID={activeGroupID}
      pathname={pathname}
      back={origin ? { href: origin.url, label: t("ui.sideMenu.back.event") } : null}
      account={account && <ShellAccount place="side" />}
      foldable={account}
      storageKey={STORAGE_SIDE_COLLAPSED}
      labels={{ fold: t("admin.shell.fold"), unfold: t("admin.shell.unfold"), close: t("admin.shell.closeMenu"), pin: t("ui.sideMenu.pin"), unpin: t("ui.sideMenu.unpin") }}
      onNavigate={onNavigate}
      onClose={onClose}
      closeClassName="rounded p-1.5 hover:bg-[var(--ib-brand-hover)] md:hidden"
      idPrefix="admin-group"
    />
  )
}
