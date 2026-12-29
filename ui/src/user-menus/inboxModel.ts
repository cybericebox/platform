// Inbox categories (docs/INBOX-DESIGN.md §2–3): pure logic shared by InboxButton and its tests.
// Part of the shared user menus (the same bytes in every frontend). No imports, so any test runner loads it.

export type InboxCategory = "requests" | "personal" | "activity"
export type InboxTab = "all" | InboxCategory
export const INBOX_CATEGORIES: readonly InboxCategory[] = ["requests", "personal", "activity"]
export const INBOX_TABS: readonly InboxTab[] = ["all", ...INBOX_CATEGORIES]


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
  // The English copy; empty or absent when the message has none.
  TitleEn?: string
  BodyEn?: string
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

/** The switcher: "All" and the categories that hold a message, read or not (`found`; the counts add what is new). With
 *  fewer than two there is nothing "All" does not show: no switcher. Null = not known yet: none either. */
export function switcherTabs(found: ReadonlySet<InboxCategory> | null, counts: InboxCounts | null): InboxTab[] {
  if (!found || !counts) return []
  const present = INBOX_CATEGORIES.filter((category) => found.has(category) || counts[category] > 0)
  return present.length > 1 ? ["all", ...present] : []
}

/** Every open starts on "Requests" when open requests exist, else on "All". */
export function resolveDefaultTab(counts: InboxCounts | null): InboxTab {
  return counts && counts.requests > 0 ? "requests" : "all"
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

/** A link the inbox may open: a site path, an anchor, http(s) or mailto; anything else is dropped. Browsers drop tabs
 *  and line breaks inside an address and read "\" as "/", so whitespace, control characters and backslashes are refused. */
export function safeHref(value: string): string | null {
  const href = value.trim()
  if (!href || [...href].some((char) => { const code = char.charCodeAt(0); return code <= 0x20 || (code >= 0x7f && code <= 0x9f) || char === "\\" })) return null
  if (href.startsWith("/")) return href.startsWith("//") ? null : href
  if (href.startsWith("#")) return href.length > 1 ? href : null
  try {
    const url = new URL(href)
    if (url.protocol === "mailto:") return href
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname && !url.username && !url.password ? href : null
  } catch {
    return null
  }
}

/** How long a pop-in stays: 5 s by default, 3 to 10 s when the message says. */
export function popInDuration(value: number | null | undefined): number {
  return value == null ? 5000 : Math.min(10000, Math.max(3000, value))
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

/** The cursor to ask "everything after" with when the inbox was empty at baseline (the empty cursor means baseline). */
export const INBOX_EMPTY_CURSOR = "1970-01-01T00:00:00Z_00000000-0000-0000-0000-000000000000"

/** API query for a tab: the site, the event scope on event sites, the category of a tab; extra = since / before. */
export function inboxQuery(site: string, tab: InboxTab, eventId?: string, extra: Record<string, string> = {}): string {
  const query = new URLSearchParams({ site })
  if (eventId) query.set("event", eventId)
  if (tab !== "all") query.set("category", tab)
  for (const [key, value] of Object.entries(extra)) query.set(key, value)
  return `?${query.toString()}`
}

/** The title and body in the language of the interface; a text without an English copy is shown as written. */
export function messageText(message: Pick<InboxMessage, "Title" | "Body" | "TitleEn" | "BodyEn">, locale: string): { title: string; body: string } {
  const english = locale.startsWith("en")
  return {
    title: (english && message.TitleEn) || message.Title,
    body: (english && message.BodyEn) || message.Body,
  }
}

/** Row time: HH:MM today, otherwise a short date with time. */
export function formatInboxTime(value: string, now = new Date(), locale = "uk-UA"): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
  if (date.toDateString() === now.toDateString()) return time
  const day = date.toLocaleDateString(locale, { day: "numeric", month: "short", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) })
  return `${day}, ${time}`
}
