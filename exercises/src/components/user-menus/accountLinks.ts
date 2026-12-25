/**
 * accountLinks.ts — the platform links of the account menu (AccountMenu.tsx draws it). Part of the shared user menus: the same bytes in every frontend (core.sha256.json).
 *
 * Every frontend shows the same entries in the same order, with the same labels and icons:
 * "Profile", "Platform panel" (admin-tier), "Exercise catalog" (admins, event staff and whoever holds a module), a
 * divider, "Cookies", a divider, "Sign out". The link to the current app is hidden; the logo
 * leads to the landing, so there is no "Home". Profile and catalog links carry return_to.
 * Sign-out, the cookie panel and a site's own items are passed to AccountMenu by the site.
 */

import { Cookie, LogOut, Puzzle, Settings, UserRound, type LucideIcon } from "lucide-react"

export type AccountApp = "main" | "id" | "admin" | "exercises" | "event"
export type AccountLinkKey = "profile" | "admin" | "exercises"
export type AccountLink = { key: AccountLinkKey; href: string }
export type AccountOrigins = { id: string; admin: string; exercises: string }
export type AccountAccess = { adminTier: boolean; catalog: boolean; returnTo: string }

/** i18n keys, the same in every app. `cookiesAria` is the full name of the short cookie label. */
export const ACCOUNT_MENU_LABELS = {
  profile: "accountMenu.profile",
  admin: "accountMenu.admin",
  exercises: "accountMenu.exercises",
  cookies: "consent.menuLabel",
  cookiesAria: "consent.settings",
  signOut: "accountMenu.signOut",
} as const

/** lucide icons, the same in every app; rendered with ACCOUNT_MENU_ICON_PROPS in the dim text colour. */
export const ACCOUNT_MENU_ICONS: Record<AccountLinkKey | "cookies" | "signOut", LucideIcon> = {
  profile: UserRound,
  admin: Settings,
  exercises: Puzzle,
  cookies: Cookie,
  signOut: LogOut,
}
export const ACCOUNT_MENU_ICON_PROPS = { size: 16, strokeWidth: 2, "aria-hidden": true } as const

/** `href` with ?return_to=<returnTo>, so the target app can offer a way back. */
export function withReturnTo(href: string, returnTo: string): string {
  if (!returnTo) return href
  return `${href}${href.includes("?") ? "&" : "?"}return_to=${encodeURIComponent(returnTo)}`
}

export function accountLinks(current: AccountApp, { adminTier, catalog, returnTo }: AccountAccess, origins: AccountOrigins): AccountLink[] {
  const links: AccountLink[] = []
  if (current !== "id") links.push({ key: "profile", href: withReturnTo(`${origins.id}/profile`, returnTo) })
  if (current !== "admin" && adminTier) links.push({ key: "admin", href: origins.admin || "/" })
  if (current !== "exercises" && catalog) links.push({ key: "exercises", href: withReturnTo(origins.exercises || "/", returnTo) })
  return links
}

/** Catalog visibility from GET /exercises/access — the same rule as the catalog's own gate. */
export function catalogAllowed(access: { IsAdmin?: boolean; CanCreateCatalog?: boolean; CanPublish?: boolean; CanDelete?: boolean; CanExport?: boolean; CanImport?: boolean; Events?: unknown[] | null; HasModuleGrants?: boolean } | null | undefined): boolean {
  if (!access) return false
  return Boolean(access.IsAdmin || access.CanCreateCatalog || access.CanPublish || access.CanDelete || access.CanExport || access.CanImport || access.HasModuleGrants) || (access.Events?.length ?? 0) > 0
}
