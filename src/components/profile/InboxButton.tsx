"use client"

/* eslint-disable @eslint-react/dom-no-dangerously-set-innerhtml -- Notification HTML is sanitized with DOMPurify at each insertion point. */

// Categorized inbox (docs/INBOX-DESIGN.md §3). The reference implementation: copied one-to-one
// to id, admin, exercises and event; each app only sets the props below.

import { functionalAllowed } from "@/lib/consent"
import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import * as Popover from "@radix-ui/react-popover"
import DOMPurify from "isomorphic-dompurify"
import { Bell, Check, ChevronRight, X } from "lucide-react"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { CrestMark, Spinner } from "@/components/ui/spinner"
import "@/components/ui/button.css"
import { Tooltip } from "@/components/ui/tooltip"

import { apiGet, apiPatch, apiPost } from "@/api/client"
import { localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { pulseNow, subscribePulse } from "@/lib/pulse"
import { NotificationMessageCard } from "./NotificationMessageCard"
import { NotificationPopIn, popInDuration } from "./NotificationPopIn"
import {
  INBOX_TABS, canResolve, countsAfterRead, countsAfterReadAll, countsAfterResolve, formatInboxTime, inTab, inboxQuery, isUnread, orderForTab,
  INBOX_EMPTY_CURSOR, INBOX_SITE, bellCount, bellLabel, safeHref, needsAction, parseCounts, parseOtherEvents, resolutionKey, resolveDefaultTab, resolverName,
  type InboxCounts, type InboxDefaultTab, type InboxMessage as Message, type InboxTab,
} from "./inboxModel"
import { keepBrand } from "@/i18n/brand"
import { focusTab, nextTabIndex } from "@/lib/tablist"
import { STORAGE_INBOX_READ } from "@/lib/storageKeys"
import { useT, useTextState } from "@/i18n/useT"

// Dropdown height cap, the same in every app: tune it here.
const panelMaxHeight = "max-h-[min(28rem,calc(100dvh-6rem))]"

// Cursors are opaque strings; an empty one means "none".
type InboxSince = { Cursor: string; Items: Message[]; Unread: number; Counts?: unknown; OtherEventsCount?: unknown }
type InboxPage = { Items: Message[]; NextCursor: string }
// A since sync never loops more than this many rounds in one go.
const MAX_SYNC_ROUNDS = 20
// A link here with ?inbox opens the dropdown on arrival (the event site's "N more in other events").
const OPEN_PARAM = "inbox"

export type InboxButtonProps = {
  /** Tab shown on every open: landing "all", id "personal", admin/exercises "requestsIfOpen", event "all" (/manage: "requests"). */
  defaultTab?: InboxDefaultTab
  /** Event-site mode: the list is scoped to this event, event labels are hidden, and other events' unread show as a footer link. */
  event?: { id: string; otherEventsHref: string }
}

// Row actions: at least 24 px tall (WCAG 2.5.8), underline on hover and focus.
const rowActionClass = "inline-flex min-h-6 items-center rounded-sm px-1 font-medium text-action hover:underline focus-visible:outline-2 focus-visible:outline-action"

function EventLabel({ name }: { name?: string | null }) {
  if (!name) return null
  return <span className="max-w-[60%] shrink-0 truncate rounded bg-soft px-1.5 py-0.5 text-2xs font-medium text-dim">{name}</span>
}

function resolvedLine(item: Message): string {
  const name = resolverName(item)
  return t(resolutionKey(item.Resolution, name !== ""), { name, time: formatInboxTime(item.ResolvedAt ?? "") })
}

export function InboxButton({ defaultTab = "all", event }: InboxButtonProps = {}) {
  const t = useT()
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
  const [error, setError] = useTextState()
  // A failed data load (list / poll): shown as the shared LoadError in the list area, never as a bar. `error` above is for actions only.
  const [loadFailure, setLoadFailure] = useState<{ error: unknown } | null>(null)
  const [resolving, setResolving] = useState<string | null>(null)
  const cursorRef = useRef<string>("")
  const unreadCountRef = useRef(0)
  const countsRef = useRef<InboxCounts | null>(null)
  const tabRef = useRef<InboxTab>("all")
  const olderCursorRef = useRef<string | null>(null)
  const loadingOlderRef = useRef(false)
  const listRevisionRef = useRef(0)
  const openRef = useRef(false)
  const syncNowRef = useRef<() => void>(() => {})
  const scrollAreaRef = useRef<HTMLDivElement | null>(null)
  const lastItemRef = useRef<HTMLLIElement | null>(null)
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
      const query = inboxQuery(current, eventId, { before })
      const page = await apiGet<InboxPage>(`/api/notifications/inbox${query}`)
      if (revision !== listRevisionRef.current) return
      olderCursorRef.current = page.NextCursor || null
      setOlderCursor(page.NextCursor || null)
      setItems((previous) => {
        const known = new Set(previous.map((item) => item.ID))
        return orderForTab([...previous, ...(page.Items ?? []).filter((item) => !known.has(item.ID))], current)
      })
      setLoadFailure(null)
    } catch (err) { setLoadFailure({ error: err }) }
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
  }, [open, olderCursor, lastItemID, loading, loadOlder])

  const refresh = useCallback((): Promise<Message[] | null> => {
    const revision = ++listRevisionRef.current
    const current = tabRef.current
    return apiGet<InboxPage>(`/api/notifications/inbox${inboxQuery(current, eventId)}`)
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
        setLoadFailure(null)
        return list
      })
      .catch((err) => { setLoadFailure({ error: err }); return null })
      .finally(() => { if (revision === listRevisionRef.current) setLoading(false) })
  }, [eventId])

  // The inbox follows the shared pulse (lib/pulse): when its Cursor or Unread changes, ask for the news
  // after the cursor we hold (a baseline first), and keep asking while the answer is behind the pulse.
  useEffect(() => {
    let active = true
    let initialized = false
    let syncing = false
    let again = false
    let pulseCursor: string | null = null
    let seen: { Cursor: string; Unread: number } | null = null
    const scope = { site: INBOX_SITE, event: eventId }
    cursorRef.current = ""
    const round = async (): Promise<boolean> => {
      const since = initialized ? (cursorRef.current || INBOX_EMPTY_CURSOR) : ""
      const result = await apiGet<InboxSince>(`/api/notifications/inbox${inboxQuery("all", eventId, { since })}`)
      if (!active) return false
      const cursor = result.Cursor ?? ""
      cursorRef.current = cursor
      if (!initialized) {
        unreadCountRef.current = result.Unread
        setUnread(result.Unread)
        applyCounts(parseCounts(result.Counts))
        setOtherEvents(parseOtherEvents(result.OtherEventsCount))
        initialized = true
        // The list itself is read only when the dropdown opens (openInbox → refresh).
        return cursor !== (pulseCursor ?? cursor)
      }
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
        setLoadFailure(null)
      }
      unreadCountRef.current = result.Unread
      setUnread(result.Unread)
      const nextCounts = parseCounts(result.Counts)
      if (nextCounts) applyCounts(nextCounts)
      if (result.OtherEventsCount !== undefined) setOtherEvents(parseOtherEvents(result.OtherEventsCount))
      if (active && poppable.length) setPopIns((previous) => [...previous, ...poppable.filter((item) => !previous.some((entry) => entry.ID === item.ID))])
      return cursor !== since && cursor !== (pulseCursor ?? cursor)
    }
    const sync = async () => {
      if (!active) return
      if (syncing) { again = true; return }
      syncing = true
      try {
        do {
          again = false
          for (let rounds = 0; rounds < MAX_SYNC_ROUNDS; rounds++) {
            if (!(await round())) break
          }
        } while (again && active)
      } catch (err) {
        if (active) { setLoadFailure({ error: err }); setLoading(false) }
      } finally {
        syncing = false
      }
    }
    const unsubscribe = subscribePulse(scope, (pulse) => {
      if (!pulse.Inbox) return
      pulseCursor = pulse.Inbox.Cursor
      if (initialized && seen && seen.Cursor === pulse.Inbox.Cursor && seen.Unread === pulse.Inbox.Unread) return
      seen = pulse.Inbox
      void sync()
    })
    // After the user's own action or a read in another tab: pulse now; only a changed pulse then asks for news.
    syncNowRef.current = () => { pulseNow(scope) }
    const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_INBOX_READ) { syncNowRef.current(); if (openRef.current) void refresh() } }
    window.addEventListener("storage", onStorage)
    return () => {
      active = false
      unsubscribe()
      syncNowRef.current = () => {}
      window.removeEventListener("storage", onStorage)
    }
  }, [refresh, applyCounts, eventId])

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
    const url = new URL(window.location.href)
    if (!url.searchParams.has(OPEN_PARAM)) return
    url.searchParams.delete(OPEN_PARAM)
    window.history.replaceState(window.history.state, "", url)
    openInbox(true)
  }, [openInbox])

  const badge = bellCount(unread, counts)
  const bell = bellLabel(unread, counts)
  const label = t(bell.key, bell.vars)
  const tabs = counts ? INBOX_TABS : []
  const tabHasUnread = items.some(isUnread) || (tab === "all" ? unread > 0 : tab !== "requests" && (counts?.[tab] ?? 0) > 0)

  function announceRead() {
    if (!functionalAllowed()) return
    try {
      const previous = window.localStorage.getItem(STORAGE_INBOX_READ)
      window.localStorage.setItem(STORAGE_INBOX_READ, previous === "1" ? "0" : "1")
    } catch { /* The pulse still synchronizes read state. */ }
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
    } catch {
      setError(() => t("inbox.readError"))
      return false
    }
  }

  async function followLink(item: Message, href: string) {
    if (!(await markRead(item))) return
    openInbox(false)
    window.location.assign(href)
  }

  // "Resolved" closes a "Lab is down" request for every recipient (§8.2).
  async function resolve(item: Message) {
    setError(null)
    setResolving(item.ID)
    let failure: (() => string) | null = null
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
      failure = () => localizedError(err)
    }
    setResolving(null)
    await refresh()
    if (failure) setError(failure)
    else syncNowRef.current()
  }

  // "Mark as read" acts on the current tab only.
  async function readAll() {
    setError(null)
    const current = tab
    try {
      await apiPatch(`/api/notifications/inbox/read-all${inboxQuery(current, eventId)}`, {})
      const now = new Date().toISOString()
      if (current === "all") {
        unreadCountRef.current = 0
        setUnread(0)
        setPopIns([])
      }
      if (countsRef.current) applyCounts(countsAfterReadAll(countsRef.current, current))
      setItems((list) => list.map((item) => inTab(item, current) ? { ...item, ReadAt: item.ReadAt ?? now } : item))
      announceRead()
      // Category totals come from the server; a sync corrects the bell right away.
      if (current !== "all") syncNowRef.current()
    } catch {
      setError(() => t("inbox.readError"))
    }
  }

  const emptyMessage = tab === "requests" ? t("inbox.emptyRequests") : t("inbox.empty")

  return <><Popover.Root open={open} onOpenChange={openInbox}>
    <Popover.Trigger asChild>
      <button type="button" aria-label={label} className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-dim hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-action">
        <Bell size={17} aria-hidden="true" />
        {badge > 0 && <span className="absolute -right-1 -top-1 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-action px-0.5 text-2xs font-semibold leading-none text-on-action">{badge > 99 ? "99+" : badge}</span>}
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content align="end" sideOffset={20} collisionPadding={12} aria-label={t("inbox.title")} className={`z-[var(--z-popover)] flex ${panelMaxHeight} w-[min(32rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-line bg-surface text-ink outline-none`}>
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 pb-2">
          <h2 className="flex text-dim"><span className="sr-only">{t("inbox.title")}</span><Bell size={19} aria-hidden="true" /></h2>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" disabled={!tabHasUnread} onClick={() => void readAll()} className="inline-flex min-h-6 items-center rounded-md px-2 text-xs font-medium text-action hover:bg-hover focus-visible:outline-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent">{t("inbox.readAll")}</button>
            <Popover.Close aria-label={t("inbox.close")} className="flex rounded-md p-1 text-dim hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-action"><X size={16} aria-hidden="true" /></Popover.Close>
          </div>
        </div>
        {/* The segmented control of the catalog's "Scope" switch (exercises-frontend). */}
        {tabs.length > 0 && <div className="shrink-0 border-b border-line px-3 pb-3">
          <div role="tablist" aria-label={t("inbox.tabs")} className="flex h-10 w-full items-center rounded-md bg-muted p-1">
            {tabs.map((value, tabIndex) => {
              const count = counts?.[value] ?? 0
              const selected = tab === value
              return <button key={value} type="button" role="tab" id={`inbox-tab-${value}`} aria-controls="inbox-tabpanel" aria-selected={selected} tabIndex={selected ? 0 : -1}
                aria-label={count > 0 ? t(value === "requests" ? "inbox.tabCountRequests" : "inbox.tabCount", { name: t(`inbox.tab.${value}`), count }) : undefined}
                onClick={() => { if (!selected) selectTab(value) }}
                onKeyDown={(keyEvent) => {
                  const to = nextTabIndex(keyEvent, tabIndex, tabs.length, "horizontal")
                  if (to === null) return
                  keyEvent.preventDefault()
                  selectTab(tabs[to])
                  focusTab(keyEvent.currentTarget, to)
                }}
                className={`inline-flex h-8 min-w-0 flex-auto items-center justify-center gap-1 rounded px-2 text-sm focus-visible:outline-2 focus-visible:outline-action ${selected ? "bg-card font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                <span className="truncate">{t(`inbox.tab.${value}`)}</span>
                {count > 0 && <span aria-hidden="true" className="text-xs tabular-nums text-dim">{count > 99 ? "99+" : count}</span>}
              </button>
            })}
          </div>
        </div>}
        {tabs.length === 0 && <div className="shrink-0 border-b border-line" />}
        {error && <p role="alert" className="mx-3 mt-3 rounded-md bg-[var(--ib-danger-bg)] p-2 text-xs text-[var(--ib-danger)]">{error}</p>}
        <div ref={scrollAreaRef} id="inbox-tabpanel" role={tabs.length ? "tabpanel" : undefined} aria-labelledby={tabs.length ? `inbox-tab-${tab}` : undefined} className="flex min-h-0 flex-col overflow-y-auto">
          {/* loading and empty share one centered box of the same height, so nothing jumps */}
          {loading || loadFailure || items.length === 0 ? <div className="flex min-h-48 flex-1 items-center justify-center">{loading ? <Spinner size="lg" label={t("common.loading")} /> : loadFailure ? <LoadError message={t("inbox.loadError")} error={loadFailure.error} compact onRetry={() => { setLoading(true); void refresh() }} /> : <EmptyState message={emptyMessage} />}</div> : <ul className="divide-y divide-line">{items.map((item, index) => {
            const href = safeHref(item.Link ?? "")
            const resolved = !!item.ResolvedAt
            const unreadItem = isUnread(item)
            return <li key={item.ID} ref={index === items.length - 1 ? lastItemRef : undefined} className={`relative px-4 py-3 hover:bg-hover ${href ? "cursor-pointer" : ""}`}>
              <NotificationMessageCard
                icon={item.Icon} tone={item.Tone} accentColor={item.AccentColor} title={item.Title}
                body={item.Body ? <span dangerouslySetInnerHTML={{ __html: keepBrand(DOMPurify.sanitize(item.Body, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] })) }} /> : undefined}
                unread={unreadItem} needsAction={needsAction(item)} resolved={resolved} compact
                timestamp={<span className="flex min-w-0 items-center justify-between gap-2">
                  {resolved
                    ? <Tooltip content={formatInboxTime(item.CreatedAt)} align="start" className="min-w-0"><span className="min-w-0 truncate">{resolvedLine(item)}</span></Tooltip>
                    : <time dateTime={item.CreatedAt} className="min-w-0 truncate">{formatInboxTime(item.CreatedAt)}</time>}
                  {!event && <EventLabel name={item.EventName} />}
                </span>}
                actions={href || unreadItem || canResolve(item) ? <>
                  {href ? <a href={href} onClick={(clickEvent) => { clickEvent.preventDefault(); void followLink(item, href) }} className={`${rowActionClass} text-sm after:absolute after:inset-0 after:content-['']`}>{t("inbox.open")}</a> : unreadItem ? <button type="button" onClick={() => void markRead(item)} className={`${rowActionClass} text-xs`}>{t("inbox.markRead")}</button> : null}
                  {canResolve(item) && <button type="button" disabled={resolving === item.ID} aria-busy={resolving === item.ID} onClick={() => void resolve(item)} className={`${rowActionClass} relative gap-1 text-xs disabled:cursor-not-allowed disabled:opacity-60`}>
                    <span className="ib-btn__faces">
                      <span className="ib-btn__face" aria-hidden={resolving === item.ID || undefined}><Check size={14} aria-hidden="true" />{t("inbox.resolve")}</span>
                      <span className="ib-btn__face ib-btn__face--busy" aria-hidden={resolving !== item.ID || undefined}>{resolving === item.ID ? <CrestMark /> : <span className="ib-btn__mark" />}{t("common.busy.resolving")}</span>
                    </span>
                  </button>}
                </> : undefined}
              />
            </li>
          })}</ul>}
          {loadingOlder && <div className="flex justify-center px-4 py-3"><Spinner size="sm" label={t("common.loading")} /></div>}
        </div>
        {event && otherEvents > 0 && <a href={event.otherEventsHref} className="flex shrink-0 items-center justify-center gap-1 border-t border-line px-4 py-2.5 text-sm font-medium text-action hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-action">
          {t("inbox.otherEvents", { count: otherEvents })}<ChevronRight size={16} aria-hidden="true" />
        </a>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
  {/* the live region is mounted before the first pop-in, so screen readers announce what arrives in it */}
  {typeof document !== "undefined" && createPortal(<div className="fixed right-4 top-20 z-[var(--z-popin)] flex max-h-[calc(100dvh-6rem)] flex-col gap-3 overflow-y-auto" aria-live="polite">
    {popIns.slice(0, 3).map((item) => <NotificationPopIn key={item.ID} message={item} onClose={() => setPopIns((current) => current.filter((entry) => entry.ID !== item.ID))} onAction={(href) => { const safe = safeHref(href); if (safe) void followLink(item, safe) }} />)}
  </div>, document.body)}
  </>
}
