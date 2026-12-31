import {
  Activity, BrainCircuit, Boxes, Bug, CalendarCheck, CalendarClock, CalendarDays, ClipboardList, Cpu, DatabaseZap, KeyRound, Layers, LayoutDashboard, Mail, MessageSquare, ScrollText, Settings, ShieldCheck, UserRound, UserSearch, Users, UsersRound, type LucideIcon,
} from "lucide-react"
import { sectionIcons } from "@ui/icons/sections"
import { NOTIFICATION_GROUP, NOTIFICATION_PAGES, type NotificationPageID } from "@ui/notifications/menu"
import { BRAIN_RIGHT } from "@/api/brain"
import { ELEVATION_READ_PERM } from "@/lib/elevationPermission"

// The pages of the panel with who sees each: the side menu draws them, and a link elsewhere follows the same rule.

// perm: one permission, or a list of which any grants the item. exact: active only on this very path.
// divider: a thin line before the item (inside a group, the blocks of its items).
// right: a right of the access model (hidden on a server without it). also: further paths that mark the item.
export type Child = { href: string; label: string; icon: LucideIcon; perm?: string | string[]; right?: string; /** Seen with the permission or the right. */ either?: boolean; exact?: boolean; also?: string; divider?: boolean }
export type Item = {
  href: string
  label: string
  icon: LucideIcon
  perm?: string
  // Opens another platform app (full navigation, not a Next.js route) with return_to back here.
  external?: boolean
  // A thin line after the item (the overview item stands apart, like "Event preparation" in the event sidebar).
  dividerAfter?: boolean
}
export type Group = { id: string; label: string; icon: LucideIcon; children: Child[] }
// Among the groups a product of one page stands as a plain item.
export type Entry = Group | { single: Child }

// Where each notification page stands in this panel and who sees it.
const NOTIFICATION_ROUTES: Record<NotificationPageID, { href: string; perm: string | string[]; also?: string }> = {
  broadcasts: { href: "/notifications/broadcasts", perm: "notifications.broadcast" },
  banners: { href: "/notifications/banners", perm: "notifications.banners.read" },
  templates: { href: "/notifications/templates/email", perm: "notifications.templates.read", also: "/notifications/templates" },
  journal: { href: "/notifications/journal", perm: "notifications.templates.read" },
  settings: { href: "/notifications/settings", perm: "notifications.settings.read" },
}

// Same shape as the event /manage sidebar: rows of one style, then collapsible groups.
export const ITEMS: Item[] = [
  { href: "/dashboard", label: "admin.nav.dashboard", icon: LayoutDashboard, dividerAfter: true },
  { href: "/events", label: "admin.nav.events", icon: CalendarDays, perm: "events.read" },
]

export const ENTRIES: Entry[] = [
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
      { href: "/laboratory/clusters", label: "admin.nav.clusters", icon: Boxes, perm: ["infrastructure.read", "platform.settings.read"] },
      { href: "/laboratory/stands", label: "admin.nav.labs", icon: sectionIcons.labs, perm: "infrastructure.read" },
      { href: "/laboratory/resources", label: "admin.nav.resources", icon: CalendarClock, perm: "infrastructure.read" },
      { href: "/laboratory/requests", label: "admin.nav.elevations", icon: Cpu, perm: [ELEVATION_READ_PERM, "infrastructure.write"] },
    ],
  },
  { single: { href: "/cyber-brain", label: "admin.nav.brain", icon: BrainCircuit, right: BRAIN_RIGHT } },
  {
    id: "analytics", label: "admin.nav.analytics", icon: sectionIcons.analytics,
    children: [
      { href: "/analytics/users", label: "admin.nav.analyticsUsers", icon: UserSearch, perm: "analytics.read" },
      { href: "/analytics/events", label: "admin.nav.analyticsEvents", icon: CalendarCheck, perm: "analytics.read" },
      { href: "/analytics/catalog", label: "admin.nav.analyticsTasks", icon: ClipboardList, perm: "analytics.read" },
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
    id: "settings", label: "admin.nav.section.settings", icon: Settings,
    children: [
      { href: "/settings/mail", label: "admin.nav.settingsMail", icon: Mail, perm: "platform.settings.read" },
      { href: "/settings/tasks", label: "admin.nav.settingsTasks", icon: ClipboardList, perm: "platform.settings.read" },
      { href: "/settings/retention", label: "admin.nav.settingsRetention", icon: DatabaseZap, perm: "platform.settings.read" },
    ],
  },
  {
    id: "logs", label: "admin.nav.section.logs", icon: ScrollText,
    children: [
      { href: "/logs/errors", label: "admin.nav.errors", icon: Bug, perm: "platform.errors.read" },
      { href: "/logs/audit", label: "admin.nav.audit", icon: ShieldCheck, perm: "platform.audit.read", right: "audit.view", either: true },
    ],
  },
]
