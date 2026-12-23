"use client"

/* eslint-disable @eslint-react/dom-no-dangerously-set-innerhtml -- Notification HTML is sanitized with DOMPurify at each insertion point. */

// Categorized inbox (docs/INBOX-DESIGN.md §3). The reference implementation: copied one-to-one
// to id, admin, exercises and event; each app only sets the props below.

import { functionalAllowed } from "@/lib/consent"
import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import * as Popover from "@radix-ui/react-popover"
import DOMPurify from "isomorphic-dompurify"
import { Bell, Check, ChevronRight, X } from "lucide-react"
import { Spinner } from "@/components/ui/spinner"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"

import { apiGet, apiPatch, apiPost } from "@/api/client"
import { PULSE_SITE, fetchInboxSince, type InboxSince } from "@/api/notifications/pulse"
import { localizedError, overloadOr } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { useRole } from "@/lib/useRole"
import { getPulseLoop } from "@/lib/pulse"
import { NotificationMessageCard } from "@/components/notifications/NotificationMessageCard"
import { NotificationPopIn } from "@/components/notifications/NotificationPopIn"
import { popInDuration } from "@/components/notifications/popInDuration"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import {
  INBOX_TABS, canResolve, countsAfterRead, countsAfterReadAll, countsAfterResolve, formatInboxTime, inTab, inboxQuery, isUnread, orderForTab,
  bellCount, bellLabel, safeHref, needsAction, parseCounts, parseOtherEvents, resolutionKey, resolveDefaultTab, resolverName,
  type InboxCounts, type InboxDefaultTab, type InboxMessage as Message, type InboxTab,
} from "./inboxModel"
import { keepBrand } from "@/i18n/brand"
import { STORAGE_INBOX_READ } from "@/lib/storageKeys"

// Dropdown height cap, the same in every app: tune it here.
const panelMaxHeight = "max-h-[min(28rem,calc(100vh-6rem))]"

type InboxPage = { Items: Message[]; NextCursor: string | null }
// After a baseline on an empty inbox the cursor is empty; only the very first call may send an empty since.
const EPOCH_CURSOR = "1970-01-01T00:00:00Z_00000000-0000-0000-0000-000000000000"
const query = (tab: InboxTab, eventId?: string, extra?: Record<string, string>) => inboxQuery(PULSE_SITE, tab, eventId, extra)
// A link here with ?inbox opens the dropdown on arrival (the event site's "N more in other events").
const OPEN_PARAM = "inbox"

export type InboxButtonProps = {
  /** Tab shown on every open: landing "all", id "personal", admin/exercises "requestsIfOpen", event "all" (/manage: "requests"). */
  defaultTab?: InboxDefaultTab
  /** Event-site mode: the list is scoped to this event, event labels are hidden, and other events' unread show as a footer link. */
  event?: { id: string; otherEventsHref: string }
}

function EventLabel({ name }: { name?: string | null }) {
  if (!name) return null
  return <span className="max-w-[60%] shrink-0 truncate rounded bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground">{name}</span>
}

function resolvedLine(item: Message): string {
  const name = resolverName(item)
  return t(resolutionKey(item.Resolution, name !== ""), { name, time: formatInboxTime(item.ResolvedAt ?? "") })
}

export function InboxButton({ defaultTab = "all", event }: InboxButtonProps = {}) {
  const allowed = useRole().can("notifications.self")
  const router = useRouter()
  const eventId = event?.id
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<InboxTab>("all")
  const [items, setItems] = useState<Message[]>([])
  const [popIns, setPopIns] = useState<Message[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [olderCursor, setOlderCursor] = useState<string | null>(null)
  const [unread, setUnread] = useState(0)
  // null = the backend has no categories yet: the dropdown shows only "All".
  const [counts, setCounts] = useState<InboxCounts | null>(null)
  const [otherEvents, setOtherEvents] = useState(0)
  // Load failures (LoadError) and action failures (inline line) are separate: only the first offers a reload.
  const [loadError, setLoadError] = useState<{ cause: unknown; older: boolean } | null>(null)
  const [actionError, setActionError] = useState("")
  const [resolving, setResolving] = useState<string | null>(null)
  const cursorRef = useRef<string | null>(null)
  const unreadCountRef = useRef(0)
  const countsRef = useRef<InboxCounts | null>(null)
  const tabRef = useRef<InboxTab>("all")
  const olderCursorRef = useRef<string | null>(null)
  const loadingOlderRef = useRef(false)
  const listRevisionRef = useRef(0)
  const openRef = useRef(false)
  const pollNowRef = useRef<() => void>(() => {})
  const scrollAreaRef = useRef<HTMLDivElement | null>(null)
  const lastItemRef = useRef<HTMLLIElement | null>(null)
  // The panel mounts after the open state flips: a state copy of the last row re-runs the observer effect once it exists.
  const [lastNode, setLastNode] = useState<HTMLLIElement | null>(null)
  const setLastItem = useCallback((node: HTMLLIElement | null) => { lastItemRef.current = node; setLastNode(node) }, [])
  const lastItemID = items[items.length - 1]?.ID

  const applyCounts = useCallback((next: InboxCounts | null) => {
    countsRef.current = next
    setCounts(next)
  }, [])

  const loadOlder = useCallback(async () => {
    const before = olderCursorRef.current
    if (!before || loadingOlderRef.current) return
    const revision = listRevisionRef.current
    const current = tabRef.current
    loadingOlderRef.current = true
    setLoadingOlder(true)
    try {
      const page = await apiGet<InboxPage>(`/api/notifications/inbox${query(current, eventId, { before })}`)
      if (revision !== listRevisionRef.current) return
      olderCursorRef.current = page.NextCursor || null
      setOlderCursor(page.NextCursor || null)
      setItems((previous) => {
        const known = new Set(previous.map((item) => item.ID))
        return orderForTab([...previous, ...(page.Items ?? []).filter((item) => !known.has(item.ID))], current)
      })
      setLoadError(null)
    } catch (cause) { setLoadError({ cause, older: true }) }
    finally { loadingOlderRef.current = false; setLoadingOlder(false) }
  }, [eventId])

  useEffect(() => {
    const area = scrollAreaRef.current
    const last = lastItemRef.current
    if (!open || !olderCursor || loading || !area || !last || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void loadOlder()
    }, { root: area })
    observer.observe(last)
    return () => observer.disconnect()
  }, [open, olderCursor, lastItemID, lastNode, loading, loadOlder])

  const refresh = useCallback((): Promise<Message[] | null> => {
    const revision = ++listRevisionRef.current
    const current = tabRef.current
    return apiGet<InboxPage>(`/api/notifications/inbox${query(current, eventId)}`)
      .then((page) => {
        if (revision !== listRevisionRef.current) return null
        const list = page?.Items ?? []
        olderCursorRef.current = page?.NextCursor || null
        setOlderCursor(page?.NextCursor || null)
        // An older refresh must not undo a successful read action.
        setItems((previous) => orderForTab(list.map((item) => ({
          ...item,
          ReadAt: item.ReadAt ?? previous.find((entry) => entry.ID === item.ID)?.ReadAt ?? null,
        })), current))
        const readById = new Map(list.map((item) => [item.ID, !isUnread(item)]))
        setPopIns((previous) => previous.filter((item) => !readById.get(item.ID)))
        setLoadError(null)
        return list
      })
      .catch((cause) => { setLoadError({ cause, older: false }); return null })
      .finally(() => { if (revision === listRevisionRef.current) setLoading(false) })
  }, [eventId])

  useEffect(() => {
    if (!allowed) return
    let active = true
    let initialized = false
    let syncing = false
    let again: { target: string | undefined } | null = null
    let seen: { cursor: string; unread: number } | null = null
    // Asks for the news after the last cursor and repeats while the answer's cursor differs from the target (the pulse's).
    const sync = async (target: string | undefined) => {
      if (!active) return
      if (syncing) { again = { target }; return }
      syncing = true
      try {
        for (let round = 0; round < 10; round++) {
          if (!initialized) {
            const baseline = await fetchInboxSince<Message>("", eventId)
            if (!active) return
            cursorRef.current = baseline.Cursor || EPOCH_CURSOR
            unreadCountRef.current = baseline.Unread
            setUnread(baseline.Unread)
            applyCounts(parseCounts(baseline.Counts))
            setOtherEvents(parseOtherEvents(baseline.OtherEventsCount))
            initialized = true
            // The list itself is read only when the dropdown opens (openInbox → refresh).
          } else {
            const result: InboxSince<Message> = await fetchInboxSince<Message>(cursorRef.current || EPOCH_CURSOR, eventId)
            if (!active) return
            cursorRef.current = result.Cursor || cursorRef.current || EPOCH_CURSOR
            const news = result.Items ?? []
            const fresh = news.filter(isUnread)
            if (openRef.current && news.length) {
              const current = tabRef.current
              setItems((previous) => {
                const known = new Set(previous.map((item) => item.ID))
                const added = news.filter((item) => !known.has(item.ID) && inTab(item, current)).reverse()
                return added.length ? orderForTab([...added, ...previous], current) : previous
              })
            }
            let poppable = fresh.filter((item) => popInDuration(item.AutoDismissMs) > 0)
            if (result.Unread !== unreadCountRef.current + fresh.length && openRef.current) {
              const latest = await refresh()
              poppable = latest ? poppable.filter((item) => latest.some((entry) => entry.ID === item.ID && isUnread(entry))) : []
            } else {
              setLoadError(null)
              setActionError("")
            }
            unreadCountRef.current = result.Unread
            setUnread(result.Unread)
            const nextCounts = parseCounts(result.Counts)
            if (nextCounts) applyCounts(nextCounts)
            if (result.OtherEventsCount !== undefined) setOtherEvents(parseOtherEvents(result.OtherEventsCount))
            if (active && poppable.length) setPopIns((previous) => [...previous, ...poppable.filter((item) => !previous.some((entry) => entry.ID === item.ID))])
          }
          if (target === undefined || cursorRef.current === (target || EPOCH_CURSOR)) break
        }
      } catch (err) {
        if (active) { setLoadError({ cause: err, older: false }); setLoading(false) }
      } finally {
        syncing = false
        if (again && active) { const next = again; again = null; queueMicrotask(() => { void sync(next.target) }) }
      }
    }
    const loop = getPulseLoop(eventId)
    const unsubscribe = loop.subscribe((pulse) => {
      if (!pulse.Inbox) return
      const { Cursor, Unread } = pulse.Inbox
      if (initialized && seen && seen.cursor === Cursor && seen.unread === Unread) return
      seen = { cursor: Cursor, unread: Unread }
      void sync(Cursor)
    })
    // A local change asks the shared pulse; only a moved cursor or unread count then fetches news.
    const syncNow = () => { loop.pulseNow(true) }
    pollNowRef.current = syncNow
    window.addEventListener("cybericebox:inbox-updated", syncNow)
    const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_INBOX_READ) { syncNow(); if (openRef.current) void refresh() } }
    window.addEventListener("storage", onStorage)
    return () => {
      active = false
      pollNowRef.current = () => {}
      unsubscribe()
      window.removeEventListener("cybericebox:inbox-updated", syncNow)
      window.removeEventListener("storage", onStorage)
    }
  }, [allowed, refresh, applyCounts, eventId])

  const selectTab = useCallback((next: InboxTab) => {
    tabRef.current = next
    setTab(next)
    setItems([])
    setOlderCursor(null)
    olderCursorRef.current = null
    setLoading(true)
    scrollAreaRef.current?.scrollTo({ top: 0 })
    void refresh()
  }, [refresh])

  const openInbox = useCallback((next: boolean) => {
    openRef.current = next
    setOpen(next)
    // The chosen tab lives while the dropdown is open; every open starts on the app's default.
    if (!next) return
    const initial = resolveDefaultTab(defaultTab, countsRef.current)
    if (initial === tabRef.current) void refresh()
    else selectTab(initial)
  }, [defaultTab, selectTab, refresh])

  useEffect(() => {
    if (!allowed) return
    const url = new URL(window.location.href)
    if (!url.searchParams.has(OPEN_PARAM)) return
    url.searchParams.delete(OPEN_PARAM)
    window.history.replaceState(window.history.state, "", url)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time open from the ?inbox link, known only after mount
    openInbox(true)
  }, [allowed, openInbox])

  if (!allowed) return null

  const badge = bellCount(unread, counts)
  const bell = bellLabel(unread, counts)
  const label = t(bell.key, bell.vars)
  const tabs = counts ? INBOX_TABS : []
  const tabHasUnread = items.some(isUnread) || (tab === "all" ? unread > 0 : tab !== "requests" && (counts?.[tab] ?? 0) > 0)

  function announceRead() {
    try {
      if (!functionalAllowed()) return
      const previous = window.localStorage.getItem(STORAGE_INBOX_READ)
      window.localStorage.setItem(STORAGE_INBOX_READ, previous === "1" ? "0" : "1")
    } catch { /* The next pulse still synchronizes read state. */ }
  }

  async function markRead(item: Message): Promise<boolean> {
    if (!isUnread(item)) return true
    try {
      await apiPatch(`/api/notifications/inbox/${encodeURIComponent(item.ID)}/read`, {})
      unreadCountRef.current = Math.max(0, unreadCountRef.current - 1)
      setUnread(unreadCountRef.current)
      if (countsRef.current) applyCounts(countsAfterRead(countsRef.current, item))
      setItems((current) => current.map((entry) => entry.ID === item.ID ? { ...entry, ReadAt: new Date().toISOString() } : entry))
      setPopIns((current) => current.filter((entry) => entry.ID !== item.ID))
      announceRead()
      return true
    } catch (err) {
      setActionError(overloadOr(err, t("inbox.markReadError")))
      return false
    }
  }

  async function followLink(item: Message, href: string) {
    if (!(await markRead(item))) return
    openInbox(false)
    // A page of this site opens in place; anything else is a normal navigation.
    const url = new URL(href, window.location.href)
    if (url.origin === window.location.origin && !url.username && !url.password && !url.pathname.startsWith("/api/")) router.push(`${url.pathname}${url.search}${url.hash}`)
    else window.location.assign(href)
  }

  // "Resolved" closes a "Lab is down" request for every recipient (§8.2).
  async function resolve(item: Message) {
    setActionError("")
    setResolving(item.ID)
    let failure = ""
    try {
      await apiPost(`/api/notifications/inbox/${encodeURIComponent(item.ID)}/resolve`, {})
      if (countsRef.current) applyCounts(countsAfterResolve(countsRef.current, item))
      if (isUnread(item)) {
        unreadCountRef.current = Math.max(0, unreadCountRef.current - 1)
        setUnread(unreadCountRef.current)
      }
      announceRead()
    } catch (err) {
      // 30217 not found, 20218 not resolvable by hand, 70219 already resolved: show why, then the current state.
      failure = localizedError(err)
    }
    setResolving(null)
    await refresh()
    if (failure) setActionError(failure)
    else pollNowRef.current()
  }

  // "Mark as read" acts on the current tab only.
  async function readAll() {
    setActionError("")
    const current = tab
    try {
      await apiPatch(`/api/notifications/inbox/read-all${query(current, eventId)}`, {})
      const now = new Date().toISOString()
      if (current === "all") {
        unreadCountRef.current = 0
        setUnread(0)
        setPopIns([])
      }
      if (countsRef.current) applyCounts(countsAfterReadAll(countsRef.current, current))
      setItems((list) => list.map((item) => inTab(item, current) ? { ...item, ReadAt: item.ReadAt ?? now } : item))
      announceRead()
      // Category totals come from the server; the since call corrects the bell right away.
      if (current !== "all") pollNowRef.current()
    } catch (err) {
      setActionError(overloadOr(err, t("inbox.readAllError")))
    }
  }

  const emptyMessage = tab === "requests" ? t("inbox.emptyRequests") : t("inbox.empty")

  return <><Popover.Root open={open} onOpenChange={openInbox}>
    <Popover.Trigger asChild>
      <button type="button" aria-label={label} className="admin-tap relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary">
        <Bell aria-hidden="true" className="h-4 w-4" />
        {badge > 0 && <span className="absolute -right-1 -top-1 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-primary px-0.5 text-2xs font-semibold leading-none text-primary-foreground">{badge > 99 ? "99+" : badge}</span>}
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content align="end" sideOffset={20} collisionPadding={12} aria-label={t("inbox.panel")} className={`z-50 flex ${panelMaxHeight} w-[min(32rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground outline-none`}>
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 pb-2">
          <h2 className="flex text-muted-foreground"><span className="sr-only">{t("inbox.title")}</span><Bell aria-hidden="true" className="h-5 w-5" /></h2>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" disabled={!tabHasUnread} onClick={() => void readAll()} className="rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent">{t("inbox.readAll")}</button>
            <Popover.Close aria-label={t("inbox.close")} className="flex rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"><X className="h-4 w-4" /></Popover.Close>
          </div>
        </div>
        {/* The segmented control of the catalog's "Scope" switch (exercises-frontend). */}
        {tabs.length > 0 && <div className="shrink-0 border-b border-border px-3 pb-3">
          <div role="tablist" aria-label={t("inbox.tabs")} className="flex h-10 w-full items-center rounded-md bg-muted p-1">
            {tabs.map((value) => {
              const count = counts?.[value] ?? 0
              const selected = tab === value
              return <button key={value} type="button" role="tab" id={`inbox-tab-${value}`} aria-controls="inbox-tabpanel" aria-selected={selected}
                aria-label={count > 0 ? t(value === "requests" ? "inbox.tabCountRequests" : "inbox.tabCount", { name: t(`inbox.tab.${value}`), count }) : undefined}
                onClick={() => { if (!selected) selectTab(value) }}
                className={`inline-flex h-8 min-w-0 flex-auto items-center justify-center gap-1 rounded px-2 text-sm focus-visible:outline-2 focus-visible:outline-primary ${selected ? "bg-card font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                <span className="truncate">{t(`inbox.tab.${value}`)}</span>
                {count > 0 && <span aria-hidden="true" className="text-xs tabular-nums text-muted-foreground">{count > 99 ? "99+" : count}</span>}
              </button>
            })}
          </div>
        </div>}
        {tabs.length === 0 && <div className="shrink-0 border-b border-border" />}
        {actionError && <p role="alert" className="mx-3 mt-3 rounded-md bg-[var(--ib-danger-bg)] p-2 text-xs text-[var(--ib-danger)]">{actionError}</p>}
        <div ref={scrollAreaRef} id="inbox-tabpanel" role={tabs.length ? "tabpanel" : undefined} aria-labelledby={tabs.length ? `inbox-tab-${tab}` : undefined} className="flex min-h-0 flex-col overflow-y-auto">
          {/* loading and empty share one centered box of the same height, so nothing jumps */}
          {loading || items.length === 0 ? <div className="flex min-h-48 flex-1 items-center justify-center">{loading ? <Spinner size="lg" label={t("inbox.loadingMessages")} /> : loadError ? <LoadError message={t("inbox.loadError")} error={loadError.cause} compact onRetry={() => { void refresh() }} /> : <EmptyState message={emptyMessage} />}</div> : <ul className="divide-y divide-border">{items.map((item, index) => {
            const href = safeHref(item.Link ?? "")
            const resolved = !!item.ResolvedAt
            const unreadItem = isUnread(item)
            return <li key={item.ID} ref={index === items.length - 1 ? setLastItem : undefined} className={`relative px-4 py-3 hover:bg-accent/50 ${resolved ? "opacity-60" : ""} ${href ? "cursor-pointer" : ""}`}>
              <NotificationMessageCard
                icon={item.Icon} tone={item.Tone} accentColor={item.AccentColor} title={item.Title}
                body={item.Body ? <span dangerouslySetInnerHTML={{ __html: keepBrand(DOMPurify.sanitize(item.Body, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] })) }} /> : undefined}
                unread={unreadItem} needsAction={needsAction(item)} compact
                timestamp={<span className="flex min-w-0 items-center justify-between gap-2">
                  {resolved
                    ? <HoverTooltip text={formatInboxTime(item.CreatedAt)} className="min-w-0"><span className="min-w-0 truncate">{resolvedLine(item)}{" "}<span className="sr-only">{formatInboxTime(item.CreatedAt)}</span></span></HoverTooltip>
                    : <time dateTime={item.CreatedAt} className="min-w-0 truncate">{formatInboxTime(item.CreatedAt)}</time>}
                  {!event && <EventLabel name={item.EventName} />}
                </span>}
                actions={href || unreadItem || canResolve(item) ? <>
                  {href ? <a href={href} onClick={(clickEvent) => { clickEvent.preventDefault(); void followLink(item, href) }} className="text-sm font-medium text-primary underline-offset-2 hover:underline after:absolute after:inset-0 after:content-['']">{t("inbox.open")}</a> : unreadItem ? <button type="button" onClick={() => void markRead(item)} className="text-xs font-medium text-primary hover:underline">{t("inbox.markRead")}</button> : null}
                  {canResolve(item) && <button type="button" disabled={resolving !== null} aria-busy={resolving === item.ID} onClick={() => void resolve(item)} className="relative z-10 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-60">
                    {resolving === item.ID ? <Spinner size="sm" label={t("admin.loading")} /> : <Check aria-hidden="true" className="h-3.5 w-3.5" />}{t("inbox.resolve")}
                  </button>}
                </> : undefined}
              />
            </li>
          })}</ul>}
          {loadError && items.length > 0 && !loading && <LoadError message={t("inbox.loadError")} error={loadError.cause} compact onRetry={() => { void (loadError.older ? loadOlder() : refresh()) }} />}
          {loadingOlder && <div className="flex justify-center px-4 py-3"><Spinner size="sm" label={t("admin.loading")} /></div>}
        </div>
        {event && otherEvents > 0 && <a href={event.otherEventsHref} className="flex shrink-0 items-center justify-center gap-1 border-t border-border px-4 py-2.5 text-sm font-medium text-primary hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
          {t("inbox.otherEvents", { count: otherEvents })}<ChevronRight aria-hidden="true" className="h-4 w-4" />
        </a>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
  {popIns.length > 0 && createPortal(<div className="fixed right-4 top-16 z-40 flex max-h-[calc(100vh-5rem)] flex-col gap-3 overflow-y-auto" aria-live="polite">
    {popIns.slice(0, 3).map((item) => <NotificationPopIn key={item.ID} message={item} onClose={() => setPopIns((current) => current.filter((entry) => entry.ID !== item.ID))} onAction={(href) => { const safe = safeHref(href); if (safe) void followLink(item, safe) }} />)}
  </div>, document.body)}
  </>
}
