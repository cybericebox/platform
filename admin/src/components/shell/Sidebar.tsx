"use client"
import { useT } from "@/i18n/useT"
import { usePendingElevations } from "@/lib/usePendingElevations"
import { Fragment, useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  ArrowLeft, Bell, CalendarCheck, CalendarDays, ChartNoAxesCombined, ChevronDown, ClipboardList, ExternalLink, Gauge, Layers,
  History, KeyRound, LayoutDashboard, UserRound, UsersRound, Mail, Megaphone, PanelLeftClose, PanelLeftOpen, MessageSquare, Puzzle, ScrollText, Send, Server, Settings, ShieldCheck, Bug, Settings2, Cpu, Users, UserSearch, X, Activity, BrainCircuit, Cable, CalendarClock,
  type LucideIcon,
} from "lucide-react"
import { BRAND_HEAD, BRAND_TAIL } from "@/i18n/brand"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { functionalAllowed } from "@/lib/consent"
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
type Child = { href: string; label: string; icon: LucideIcon; perm?: string | string[]; right?: string; exact?: boolean; also?: string; divider?: boolean }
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

// Same shape as the event /manage sidebar: rows of one style, then collapsible groups.
const ITEMS: Item[] = [
  { href: "/dashboard", label: "admin.nav.dashboard", icon: LayoutDashboard, dividerAfter: true },
  { href: "/events", label: "admin.nav.events", icon: CalendarDays, perm: "events.read" },
  { href: exercisesOrigin, label: "admin.nav.exercises", icon: Puzzle, perm: "exercises.read", external: true },
]

const GROUPS: Group[] = [
  {
    id: "users", label: "admin.nav.usersAndAccess", icon: Users,
    children: [
      { href: "/users", label: "admin.nav.users", icon: UserRound, perm: "users.read" },
      { href: "/access/groups", label: "admin.nav.groups", icon: UsersRound, right: "groups.manage" },
      { href: "/access", label: "admin.nav.roles", icon: KeyRound, right: "roles.view", exact: true, also: "/access/role" },
      { href: "/access/journal", label: "admin.nav.journal", icon: History, right: "audit.view" },
    ],
  },
  {
    id: "analytics", label: "admin.nav.analytics", icon: ChartNoAxesCombined,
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
    // Three blocks split by thin dividers: actions, settings (templates + notification settings), log.
    id: "notifications", label: "admin.nav.notifications", icon: Bell,
    children: [
      { href: "/notifications/broadcasts", label: "admin.nav.notif.broadcasts", icon: Send, perm: "notifications.broadcast" },
      { href: "/notifications/banners", label: "admin.nav.notif.banners", icon: Megaphone, perm: "notifications.banners.read" },
      { href: "/notifications/templates/email", label: "admin.nav.notif.templates", icon: Mail, perm: "notifications.templates.read", also: "/notifications/templates", divider: true },
      { href: "/notifications/settings", label: "admin.nav.notif.settings", icon: Settings2, perm: "notifications.settings.read" },
      { href: "/notifications/logs", label: "admin.nav.notif.logs", icon: ScrollText, perm: "notifications.templates.read", divider: true },
    ],
  },
  {
    // Four blocks split by thin dividers: resources, Cyber Brain, logs, settings.
    id: "platform", label: "admin.nav.section.platform", icon: Layers,
    children: [
      { href: "/labs", label: "admin.nav.labs", icon: Server, perm: "infrastructure.read" },
      { href: "/agents", label: "admin.nav.agents", icon: Cable, perm: "infrastructure.read" },
      { href: "/resources", label: "admin.nav.resources", icon: CalendarClock, perm: "infrastructure.read" },
      { href: "/elevations", label: "admin.nav.elevations", icon: Cpu, perm: ELEVATION_READ_PERM },
      { href: "/brain", label: "admin.nav.brain", icon: BrainCircuit, right: BRAIN_RIGHT, divider: true },
      { href: "/audit", label: "admin.nav.audit", icon: ShieldCheck, perm: "platform.audit.read", divider: true },
      { href: "/errors", label: "admin.nav.errors", icon: Bug, perm: "platform.errors.read" },
      { href: "/settings", label: "admin.nav.settings", icon: Settings, perm: "platform.settings.read", divider: true },
    ],
  },
]

// usePathname ends with a slash (trailingSlash export), the hrefs do not.
const isActive = (pathname: string, href: string, exact?: boolean) => {
  const here = pathname.replace(/\/$/, "") || "/"
  return here === href || (!exact && here.startsWith(href + "/"))
}

/** The sidebar group of a page ("Users and access"), for the path in the top bar; null for a page outside the groups. */
export function navGroupLabel(pathname: string): string | null {
  return GROUPS.find((group) => group.children.some((child) => isActive(pathname, child.href) || (!!child.also && isActive(pathname, child.also))))?.label ?? null
}

function readFolded(): boolean {
  try { return window.localStorage.getItem(STORAGE_SIDE_COLLAPSED) === "1" } catch { return false }
}
function keepFolded(folded: boolean) {
  if (!functionalAllowed()) return
  try { if (folded) window.localStorage.setItem(STORAGE_SIDE_COLLAPSED, "1"); else window.localStorage.removeItem(STORAGE_SIDE_COLLAPSED) } catch { /* Blocked storage: the choice lives until a reload. */ }
}

// account: the bell and the account menu stand at the bottom (a wide screen; on a phone they are in the top bar).
export function Sidebar({ onNavigate, onClose, account = false }: { onNavigate?: () => void; onClose?: () => void; account?: boolean }) {
  const t = useT()
  const pathname = usePathname()
  const { can } = useRole()
  // Folded to a strip of icons by hand (a wide screen only); kept in this browser.
  const [folded, setFolded] = useState(() => account && readFolded())
  const fold = (next: boolean) => { setFolded(next); keepFolded(next) }
  const allowed = (perm?: string | string[]) => !perm || (Array.isArray(perm) ? perm.some(can) : can(perm))

  const { has } = useAccess()
  const shown = (child: Child) => child.right ? has(child.right) : allowed(child.perm)
  const current = (child: Child) => isActive(pathname, child.href, child.exact) || (!!child.also && isActive(pathname, child.also))
  const items = ITEMS.filter((item) => allowed(item.perm))
  const groups = GROUPS
    .map((group) => ({ ...group, children: group.children.filter(shown) }))
    .filter((group) => group.children.length > 0)

  // The group that holds the current page opens on its own, at mount and on every navigation (a link elsewhere in the app can
  // change the page without a click here); the reader can still open or close any group by hand.
  // Looked up among all items: the rights arrive after the menu, and the group of the page is open when its item appears.
  const activeGroupID = GROUPS.find((group) => group.children.some(current))?.id ?? null
  const hasElevations = groups.some((group) => group.children.some((child) => child.href === "/elevations"))
  const pendingElevations = usePendingElevations(hasElevations)
  const [openGroupID, setOpenGroupID] = useState<string | null>(activeGroupID)
  const [seenPathname, setSeenPathname] = useState(pathname)
  if (seenPathname !== pathname) {
    setSeenPathname(pathname)
    if (activeGroupID) setOpenGroupID(activeGroupID)
  }

  // Set when the user came from an event's /manage (a validated `?from=`, kept for the session).
  const [origin, setOrigin] = useState<EventReturn | null>(null)
  useEffect(() => {
    let storage: Storage | null = null
    try { storage = window.sessionStorage } catch { /* Blocked storage: only the address counts. */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only state, unknown on the server
    setOrigin(readEventReturn(window.location.search ?? "", storage))
  }, [])

  return (
    <aside data-folded={folded || undefined} className="ib-admin-side h-full w-[var(--ib-admin-side-w)] shrink-0 bg-[var(--ib-brand)] text-[var(--ib-on-brand)]" aria-label={t("admin.shell.title")}>
      <div className="ib-admin-side__head">
        <Logo size={32} />
        <div className="ib-admin-side__title">
          <b className="truncate">{BRAND_HEAD}<span className="text-[var(--ib-ice-on-brand)]">ICE</span>{BRAND_TAIL}</b>
          <small>{t("admin.shell.title")}</small>
        </div>
        {account && <HoverTooltip text={t(folded ? "admin.shell.unfold" : "admin.shell.fold")} side="right"><button type="button" onClick={() => fold(!folded)} aria-expanded={!folded} aria-label={t(folded ? "admin.shell.unfold" : "admin.shell.fold")} className="ib-admin-side__fold">{folded ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}</button></HoverTooltip>}
        {onClose && <button type="button" onClick={onClose} aria-label={t("admin.shell.closeMenu")} className="rounded p-1.5 hover:bg-[var(--ib-brand-hover)] md:hidden"><X className="h-5 w-5" /></button>}
      </div>
      <nav className="ib-admin-side__nav" aria-label={t("admin.shell.navLabel")}>
        {items.map((item) => <Fragment key={item.href}>
          {item.external
            ? <ExternalNavLink item={item} folded={folded} />
            : <FoldedTip text={folded ? t(item.label) : ""}><Link className="ib-admin-side__item" href={item.href} aria-current={isActive(pathname, item.href) ? "page" : undefined} onClick={onNavigate}>
              <item.icon aria-hidden="true" /><span className="ib-admin-side__label">{t(item.label)}</span>
            </Link></FoldedTip>}
          {item.dividerAfter && <hr className="ib-admin-side__rule" />}
        </Fragment>)}
        {groups.map((group) => {
          const isOpen = !folded && openGroupID === group.id
          return (
            <section className="ib-admin-side__section" key={group.id} aria-label={t(group.label)}>
              <FoldedTip text={folded ? t(group.label) : ""}><button className="ib-admin-side__item ib-admin-side__heading" type="button" aria-expanded={isOpen} aria-controls={`admin-group-${group.id}`} data-current={(folded && group.id === activeGroupID) || undefined}
                onClick={() => { if (folded) { fold(false); setOpenGroupID(group.id) } else setOpenGroupID((current) => current === group.id ? null : group.id) }}>
                <group.icon aria-hidden="true" /><span className="ib-admin-side__label !whitespace-normal leading-tight">{t(group.label)}</span><ChevronDown aria-hidden="true" />
              </button></FoldedTip>
              <div id={`admin-group-${group.id}`} className="ib-admin-side__items" hidden={!isOpen}>
                {group.children.map((child, index) => (
                  <Fragment key={child.href}>
                    {child.divider && index > 0 && <hr className="ib-admin-side__divider" />}
                    <Link className="ib-admin-side__item" href={child.href} aria-current={current(child) ? "page" : undefined} onClick={onNavigate}>
                      <child.icon aria-hidden="true" /><span className="ib-admin-side__label">{t(child.label)}</span>
                      {child.href === "/elevations" && pendingElevations > 0 && <span className="ib-admin-side__count" aria-label={t("admin.nav.elevations.pending", { count: pendingElevations })}>{pendingElevations}</span>}
                    </Link>
                  </Fragment>
                ))}
              </div>
            </section>
          )
        })}
      </nav>
      {/* the way back to the event the person came from: a block of its own */}
      {origin && <div className="ib-admin-side__foot">
        <a className="ib-admin-side__item" href={origin.url}><ArrowLeft aria-hidden="true" /><span className="ib-admin-side__label" data-overflow-tip={origin.name ? t("admin.nav.returnToEvent", { name: origin.name }) : t("admin.nav.returnToEventNoName")}>{origin.name ? t("admin.nav.returnToEvent", { name: origin.name }) : t("admin.nav.returnToEventNoName")}</span></a>
      </div>}
      {account && <div className="ib-admin-side__foot"><ShellAccount place="side" /></div>}
    </aside>
  )
}

/** The name of an item beside its icon while the menu is folded. */
function FoldedTip({ text, children }: { text: string; children: React.ReactElement }) {
  return text ? <HoverTooltip text={text} side="right">{children}</HoverTooltip> : children
}

function ExternalNavLink({ item, folded }: { item: Item; folded: boolean }) {
  const t = useT()
  const returnTo = typeof window !== "undefined" ? window.location.href : ""
  return (
    <FoldedTip text={folded ? t(item.label) : ""}><a className="ib-admin-side__item" href={withReturnTo(item.href, returnTo)}>
      <item.icon aria-hidden="true" /><span className="ib-admin-side__label">{t(item.label)}</span><ExternalLink aria-hidden="true" className="!h-3.5 !w-3.5 text-[var(--ib-on-brand-3)]" />
    </a></FoldedTip>
  )
}
