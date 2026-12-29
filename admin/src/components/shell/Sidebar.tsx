"use client"
import { useT } from "@/i18n/useT"
import { usePendingElevations } from "@/lib/usePendingElevations"
import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import {
  CalendarCheck, CalendarDays, ClipboardList, Gauge, Layers, KeyRound, LayoutDashboard, UserRound, UsersRound, MessageSquare, Puzzle, ShieldCheck, Bug, Cpu, Users, UserSearch, Activity, BrainCircuit, Cable, CalendarClock, type LucideIcon, MonitorCog, Settings,
} from "lucide-react"
import { sectionIcons } from "@ui/icons/sections"
import { NOTIFICATION_GROUP, NOTIFICATION_PAGES, type NotificationPageID } from "@ui/notifications/menu"
import { BRAND_HEAD, BRAND_TAIL } from "@/i18n/brand"
import { SideMenu, type SideGroup, type SideItem } from "@ui/side-menu/SideMenu"
import { STORAGE_SIDE_COLLAPSED } from "@/lib/storageKeys"
import { ShellAccount } from "./ShellAccount"
import { Logo } from "@/components/brand/Logo"
import { ELEVATION_READ_PERM } from "@/lib/elevationPermission"
import { BRAIN_RIGHT } from "@/api/brain"
import { useRole } from "@/lib/useRole"
import { useAccess } from "@/lib/access"
import { exercisesOrigin } from "@/lib/origins"
import { withReturnTo } from "@/components/user-menus/accountLinks"
import { readEventReturn, type EventReturn } from "@/lib/returnOrigin"

// perm: one permission, or a list of which any grants the item. exact: active only on this very path.
// divider: a thin line before the item (inside a group, the blocks of its items).
// right: a right of the access model (hidden on a server without it). also: further paths that mark the item.
type Child = { href: string; label: string; icon: LucideIcon; perm?: string | string[]; right?: string; /** Seen with the permission or the right. */ either?: boolean; exact?: boolean; also?: string; divider?: boolean }
type Item = {
  href: string
  label: string
  icon: LucideIcon
  perm?: string
  // Opens another platform app (full navigation, not a Next.js route) with return_to back here.
  external?: boolean
  // A thin line after the item (the overview item stands apart, like "Event preparation" in the event sidebar).
  dividerAfter?: boolean
}
type Group = { id: string; label: string; icon: LucideIcon; children: Child[] }
// Among the groups a product of one page stands as a plain item.
type Entry = Group | { single: Child }

// Where each notification page stands in this panel and who sees it.
const NOTIFICATION_ROUTES: Record<NotificationPageID, { href: string; perm: string | string[]; also?: string }> = {
  broadcasts: { href: "/notifications/broadcasts", perm: "notifications.broadcast" },
  banners: { href: "/notifications/banners", perm: "notifications.banners.read" },
  templates: { href: "/notifications/templates/email", perm: "notifications.templates.read", also: "/notifications/templates" },
  journal: { href: "/notifications/journal", perm: "notifications.templates.read" },
  settings: { href: "/notifications/settings", perm: "notifications.settings.read" },
}

// Same shape as the event /manage sidebar: rows of one style, then collapsible groups.
const ITEMS: Item[] = [
  { href: "/dashboard", label: "admin.nav.dashboard", icon: LayoutDashboard, dividerAfter: true },
  { href: "/events", label: "admin.nav.events", icon: CalendarDays, perm: "events.read" },
  { href: exercisesOrigin, label: "admin.nav.exercises", icon: Puzzle, perm: "exercises.read", external: true },
]

const ENTRIES: Entry[] = [
  {
    id: "users", label: "admin.nav.usersAndAccess", icon: Users,
    children: [
      { href: "/users", label: "admin.nav.users", icon: UserRound, perm: "users.read" },
      { href: "/access/groups", label: "admin.nav.groups", icon: UsersRound, right: "groups.manage" },
      { href: "/access", label: "admin.nav.roles", icon: KeyRound, right: "roles.view", exact: true, also: "/access/role" },
    ],
  },
  {
    id: "labs", label: "admin.nav.section.labs", icon: Layers,
    children: [
      { href: "/labs", label: "admin.nav.labs", icon: sectionIcons.labs, perm: "infrastructure.read" },
      { href: "/agents", label: "admin.nav.agents", icon: Cable, perm: "infrastructure.read" },
      { href: "/resources", label: "admin.nav.resources", icon: CalendarClock, perm: "infrastructure.read" },
      { href: "/elevations", label: "admin.nav.elevations", icon: Cpu, perm: ELEVATION_READ_PERM },
    ],
  },
  { single: { href: "/brain", label: "admin.nav.brain", icon: BrainCircuit, right: BRAIN_RIGHT } },
  {
    id: "analytics", label: "admin.nav.analytics", icon: sectionIcons.analytics,
    children: [
      { href: "/analytics", label: "admin.nav.analyticsOverview", icon: Gauge, perm: "analytics.read", exact: true },
      { href: "/analytics/users", label: "admin.nav.analyticsUsers", icon: UserSearch, perm: "analytics.read" },
      { href: "/analytics/events", label: "admin.nav.analyticsEvents", icon: CalendarCheck, perm: "analytics.read" },
      { href: "/analytics/tasks", label: "admin.nav.analyticsTasks", icon: ClipboardList, perm: "analytics.read" },
      { href: "/analytics/infrastructure", label: "admin.nav.analyticsInfrastructure", icon: Activity, perm: "analytics.read" },
      { href: "/analytics/notifications", label: "admin.nav.analyticsNotifications", icon: MessageSquare, perm: "analytics.read" },
    ],
  },
  {
    // The same list as in the event panel (@ui/notifications/menu).
    id: "notifications", label: NOTIFICATION_GROUP.label, icon: NOTIFICATION_GROUP.icon,
    children: NOTIFICATION_PAGES.map((page) => ({ label: page.label, icon: page.icon, divider: page.id === "templates", ...NOTIFICATION_ROUTES[page.id] })),
  },
  {
    id: "system", label: "admin.nav.section.system", icon: MonitorCog,
    children: [
      { href: "/errors", label: "admin.nav.errors", icon: Bug, perm: "platform.errors.read" },
      { href: "/audit", label: "admin.nav.audit", icon: ShieldCheck, perm: "platform.audit.read", right: "audit.view", either: true },
      { href: "/settings", label: "admin.nav.settings", icon: Settings, perm: "platform.settings.read" },
    ],
  },
]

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

  const { has } = useAccess()
  const shown = (child: Child) => child.either ? has(child.right!) || allowed(child.perm) : child.right ? has(child.right) : allowed(child.perm)
  const current = (child: Child) => isActive(pathname, child.href, child.exact) || (!!child.also && isActive(pathname, child.also))
  const items = ITEMS.filter((item) => allowed(item.perm))
  const entries = ENTRIES.flatMap((entry): Entry[] => {
    if ("single" in entry) return shown(entry.single) ? [entry] : []
    const children = entry.children.filter(shown)
    return children.length ? [{ ...entry, children }] : []
  })

  // Looked up among all items: the rights arrive after the menu, and the group of the page is open when its item appears.
  const activeGroupID = GROUPS.find((group) => group.children.some(current))?.id ?? null
  const hasElevations = entries.some((entry) => !("single" in entry) && entry.children.some((child) => child.href === "/elevations"))
  const pendingElevations = usePendingElevations(hasElevations)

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
    trail: child.href === "/elevations" && pendingElevations > 0 && <span className="ib-admin-side__count" aria-label={t("admin.nav.elevations.pending", { count: pendingElevations })}>{pendingElevations}</span>,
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
