// Inbox categories (docs/INBOX-DESIGN.md §2–3): pure logic shared by InboxButton and its tests.
// No React here: only the locale of the page comes from the app.

import { locale as uiLocale } from "@/i18n/t"

export type InboxCategory = "requests" | "personal" | "activity"
export type InboxTab = "all" | InboxCategory
export const INBOX_TABS: readonly InboxTab[] = ["all", "requests", "personal", "activity"]

/** Default tab per app: a fixed tab, or "Requests" when open requests exist, else "All" (admin, exercises). */
export type InboxDefaultTab = InboxTab | "requestsIfOpen"

/** Tab counts: requests = open requests; the others = unread. */
export type InboxCounts = Record<InboxTab, number>

// expired (the event ended undecided) and withdrawn (the applicant left) are system closures: no resolver name.
export type InboxResolution = "approved" | "rejected" | "fixed" | "resolved" | "expired" | "withdrawn"
export const INBOX_RESOLUTIONS: readonly InboxResolution[] = ["approved", "rejected", "fixed", "resolved", "expired", "withdrawn"]
const SYSTEM_RESOLUTIONS: readonly string[] = ["expired", "withdrawn"]

export type InboxMessage = {
  ID: string
  Title: string
  Body: string
  Link: string
  Icon?: string
  Tone?: string
  AccentColor?: string
  AutoDismissMs?: number | null
  Actions?: { label: string; href: string }[] | null
  ReadAt: string | null
  CreatedAt: string
  // Set when the notification belongs to an Event; labelled with its name.
  EventID?: string | null
  EventName?: string | null
  EventTag?: string | null
  // Categories (docs/INBOX-DESIGN.md §8.3; absent on older backends).
  Type?: string
  Category?: InboxCategory
  ActionRequired?: boolean
  ResolvedAt?: string | null
  // The server says whether the recipient may close this open request by hand.
  Resolvable?: boolean
  Resolution?: InboxResolution | null
  // null when the system closed the request.
  ResolvedBy?: { ID: string; Name: string } | null
}

/** Categories are on when the inbox answer carries a Counts object (older backends omit it). */
export function parseCounts(value: unknown): InboxCounts | null {
  if (!value || typeof value !== "object") return null
  const raw = value as Record<string, unknown>
  const num = (key: string) => {
    const n = raw[key]
    return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  }
  return { all: num("All"), requests: num("Requests"), personal: num("Personal"), activity: num("Activity") }
}

export function parseOtherEvents(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

export function isCategory(value: unknown): value is InboxCategory {
  return value === "requests" || value === "personal" || value === "activity"
}

/** An open request waits for a decision (§8.3: ActionRequired and not resolved); it counts in "Requests" even when read. */
export function isOpenRequest(item: InboxMessage): boolean {
  return !!item.ActionRequired && !item.ResolvedAt
}

/** The server marks resolved copies read, so ReadAt alone decides. */
export function isUnread(item: InboxMessage): boolean {
  return !item.ReadAt
}

/** "Resolved" is offered only where the server allows it (Resolvable). */
export function canResolve(item: InboxMessage): boolean {
  return isOpenRequest(item) && item.Resolvable === true
}

/** "Needs action": an open request keeps asking for a decision even after it was read. */
export function needsAction(item: InboxMessage): boolean {
  return isOpenRequest(item)
}

export function resolveDefaultTab(defaultTab: InboxDefaultTab, counts: InboxCounts | null): InboxTab {
  if (!counts) return "all"
  if (defaultTab === "requestsIfOpen") return counts.requests > 0 ? "requests" : "all"
  return defaultTab
}

/** Whether an item belongs in the list of a tab. */
export function inTab(item: InboxMessage, tab: InboxTab): boolean {
  return tab === "all" || item.Category === tab
}

/** "Requests": open requests first, the rest below; each group keeps the server's newest-first order. */
export function orderForTab(items: InboxMessage[], tab: InboxTab): InboxMessage[] {
  if (tab !== "requests") return items
  return [...items.filter(isOpenRequest), ...items.filter((item) => !isOpenRequest(item))]
}

/** Who resolved a request; empty for system resolutions. */
export function resolverName(item: InboxMessage): string {
  return item.ResolvedBy?.Name?.trim() ?? ""
}

/** The bell: unread plus open requests (Counts.All); older backends send only UnreadCount. */
export function bellCount(unread: number, counts: InboxCounts | null): number {
  return counts ? counts.all : unread
}

/** What the bell counts, for its label: open requests (they stay until decided, read or not) and the other unread items.
 *  Counts.All = open requests + unread personal + unread activity. */
export function bellLabel(unread: number, counts: InboxCounts | null): { key: string; vars: Record<string, number> } {
  if (!counts) return unread ? { key: "inbox.titleUnread", vars: { count: unread } } : { key: "inbox.title", vars: {} }
  const requests = counts.requests
  const other = Math.max(0, counts.all - requests)
  if (requests && other) return { key: "inbox.titleBoth", vars: { requests, unread: other } }
  if (requests) return { key: "inbox.titleRequests", vars: { count: requests } }
  if (other) return { key: "inbox.titleUnread", vars: { count: other } }
  return { key: "inbox.title", vars: {} }
}

/** A link the inbox may open: a site path, an anchor, http(s) or mailto; anything else is dropped. */
export function safeHref(value: string): string | null {
  const href = value.trim()
  if (href.startsWith("/") && !href.startsWith("//")) return href
  if (href.startsWith("#") || /^https?:\/\/|^mailto:/i.test(href)) return href
  return null
}

/** Optimistic counts after one item is read locally (the next poll corrects them).
 *  Counts.All = open requests + unread personal + unread activity. */
export function countsAfterRead(counts: InboxCounts, item: InboxMessage): InboxCounts {
  if (!isUnread(item) || isOpenRequest(item)) return counts
  const next = { ...counts, all: Math.max(0, counts.all - 1) }
  if (item.Category === "personal" || item.Category === "activity") next[item.Category] = Math.max(0, next[item.Category] - 1)
  return next
}

/** Optimistic counts after "Resolved": the request leaves "Requests" and the bell. */
export function countsAfterResolve(counts: InboxCounts, item: InboxMessage): InboxCounts {
  if (!isOpenRequest(item)) return counts
  return { ...counts, all: Math.max(0, counts.all - 1), requests: Math.max(0, counts.requests - 1) }
}

/** Optimistic counts after "Mark as read" on a tab; open requests stay open. */
export function countsAfterReadAll(counts: InboxCounts, tab: InboxTab): InboxCounts {
  if (tab === "all") return { ...counts, all: counts.requests, personal: 0, activity: 0 }
  if (tab === "requests") return counts
  return { ...counts, all: Math.max(0, counts.all - counts[tab]), [tab]: 0 }
}

/** i18n key for the resolved line: with the resolver's name, or the label alone (system closures, no name). */
export function resolutionKey(resolution: string | null | undefined, hasName: boolean): string {
  const known = INBOX_RESOLUTIONS.includes(resolution as InboxResolution) ? resolution! : "other"
  return `inbox.resolved.${known}${hasName && !SYSTEM_RESOLUTIONS.includes(known) ? "" : ".system"}`
}

/** Site of the notification API; the pulse and every inbox call carry it. */
export const INBOX_SITE = "id"

/** The cursor to ask "everything after" with when the inbox was empty at baseline (the empty cursor means baseline). */
export const INBOX_EMPTY_CURSOR = "1970-01-01T00:00:00Z_00000000-0000-0000-0000-000000000000"

/** API query for a tab: the site, the event scope on event sites, the category of a tab; extra = since / before. */
export function inboxQuery(tab: InboxTab, eventId?: string, extra: Record<string, string> = {}): string {
  const query = new URLSearchParams({ site: INBOX_SITE })
  if (eventId) query.set("event", eventId)
  if (tab !== "all") query.set("category", tab)
  for (const [key, value] of Object.entries(extra)) query.set(key, value)
  return `?${query.toString()}`
}

/** Row time: HH:MM today, otherwise a short date with time. */
export function formatInboxTime(value: string, now = new Date(), locale = uiLocale): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
  if (date.toDateString() === now.toDateString()) return time
  const day = date.toLocaleDateString(locale, { day: "numeric", month: "short", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) })
  return `${day}, ${time}`
}
