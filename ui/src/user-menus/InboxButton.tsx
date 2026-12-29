"use client"

/* eslint-disable @eslint-react/dom-no-dangerously-set-innerhtml -- Notification HTML is sanitized with DOMPurify at each insertion point. */

// Part of the shared user menus: the same bytes in every frontend (core.sha256.json). Change it in all five.

// Categorized inbox (docs/INBOX-DESIGN.md §3, §8): the bell, the window behind it and the pop-ins.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactElement } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import * as Popover from "@radix-ui/react-popover"
import DOMPurify from "isomorphic-dompurify"
import { Bell, Check, ChevronRight, X } from "lucide-react"

import {
  INBOX_CATEGORIES, INBOX_EMPTY_CURSOR, bellCount, bellLabel, canResolve, countsAfterRead, countsAfterReadAll, countsAfterResolve, formatInboxTime, inTab, messageText,
  inboxQuery, isCategory, isUnread, needsAction, orderForTab, parseCounts, parseOtherEvents, popInDuration, resolutionKey, resolveDefaultTab, resolverName, safeHref, switcherTabs,
  type InboxCategory, type InboxCounts, type InboxMessage as Message, type InboxTab,
} from "./inboxModel"
import { useCloseFocus } from "./closeFocus"
import { InboxEmpty } from "./InboxEmpty"
import { NotificationMessageCard } from "./NotificationCard"
import { NotificationPopIn } from "./NotificationPopIn"
import {
  INBOX_READ_KEY, LoadFailed, Loader, SITE, Tooltip, api, canStore, pulseNow, subscribeInbox, useHeaderText, useLeaveGuard,
} from "@host/components/user-menus/site"
import "./user-menus.css"

// A link here with ?inbox opens the window on arrival (the event site's "N more in other events").
const OPEN_PARAM = "inbox"
const INBOX_UPDATED_EVENT = "cybericebox:inbox-updated"
/** A page asks to show the window (after a test message came there). */
const INBOX_OPEN_EVENT = "cybericebox:inbox-open"
// Loop bound of one catch-up.
const MAX_SYNC_ROUNDS = 20

type InboxSince = { Cursor?: string; Items?: Message[] | null; Unread: number; Counts?: unknown; OtherEventsCount?: unknown }
type InboxPage = { Items?: Message[] | null; NextCursor?: string | null }
// What failed, not its text: the line follows the language.
type ActionError = null | { key: string } | { cause: unknown }

export type InboxButtonProps = {
  /** Event-site mode: the list is scoped to this event, event labels are hidden, and other events' unread show as a footer link. */
  event?: { id: string; otherEventsHref: string; thisSiteOnly?: boolean }
  /** False: the account has no right to its notifications, so there is no bell. */
  enabled?: boolean
  /** A site's own trigger (the event's participant sidebar); it opens the same window. */
  trigger?: (label: string, badge: string) => ReactElement
  side?: "bottom" | "right"
  align?: "start" | "end"
}

// A page of this site opens in place; another site, the API, a file or an anchor of this very page is left to the browser.
function opensInPlace(target: URL): boolean {
  const { origin, pathname, search } = window.location
  if (target.origin !== origin || target.username || target.password || /^\/(api|_next)(\/|$)/.test(target.pathname) || /\.[a-z0-9]+$/i.test(target.pathname)) return false
  return !(target.hash && target.pathname === pathname && target.search === search)
}

// Which categories hold a message, read or not: the first page of "All" says, and where there are older pages, one look
// into each category it did not show. The counts cannot tell this: they leave read messages out.
async function findCategories(all: InboxPage, eventId: string | undefined): Promise<Set<InboxCategory>> {
  const found = new Set((all.Items ?? []).map((item) => item.Category).filter(isCategory))
  if (all.NextCursor) {
    await Promise.all(INBOX_CATEGORIES.filter((category) => !found.has(category)).map(async (category) => {
      const page = await api.get<InboxPage>(`/api/notifications/inbox${inboxQuery(SITE, category, eventId)}`)
      if (page.Items?.length) found.add(category)
    }))
  }
  return found
}

export function InboxButton({ event, enabled = true, trigger, side = "bottom", align = "end" }: InboxButtonProps = {}) {
  const { t, locale, keepBrand, errorText } = useHeaderText()
  const router = useRouter()
  const guard = useLeaveGuard()
  const eventId = event?.id
  const [open, setOpen] = useState(false)
  const closeFocus = useCloseFocus()
  const [tab, setTab] = useState<InboxTab>("all")
  const [items, setItems] = useState<Message[]>([])
  const [popIns, setPopIns] = useState<Message[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [olderCursor, setOlderCursor] = useState<string | null>(null)
  const [unread, setUnread] = useState(0)
  // null = the backend has no categories yet: the window shows only "All".
  const [counts, setCounts] = useState<InboxCounts | null>(null)
  const [otherEvents, setOtherEvents] = useState(0)
  // The categories that hold a message; null until the first answer, so the switcher never flashes in and out.
  const [found, setFound] = useState<ReadonlySet<InboxCategory> | null>(null)
  const foundRef = useRef<ReadonlySet<InboxCategory> | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  // Load failures (LoadFailed in the list area) and action failures (one line above the list) are separate.
  const [error, setError] = useState<ActionError>(null)
  const [loadFailure, setLoadFailure] = useState<{ cause: unknown } | null>(null)
  const clientReady = useSyncExternalStore(() => () => {}, () => true, () => false)
  // Resolves go through one promise chain, so quick clicks never race; the list refetches once the chain is empty.
  const resolveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const resolvesPendingRef = useRef(0)
  const cursorRef = useRef("")
  const unreadCountRef = useRef(0)
  const countsRef = useRef<InboxCounts | null>(null)
  const tabRef = useRef<InboxTab>("all")
  // The tab the rows on screen were read for.
  const rowsTabRef = useRef<InboxTab>("all")
  const olderCursorRef = useRef<string | null>(null)
  const loadingOlderRef = useRef(false)
  const listRevisionRef = useRef(0)
  const openRef = useRef(false)
  const syncNowRef = useRef<() => void>(() => {})
  const scrollAreaRef = useRef<HTMLDivElement | null>(null)
  const lastItemRef = useRef<HTMLLIElement | null>(null)
  // The panel mounts after the open state flips: a state copy of the last row re-runs the observer effect once it exists.
  const [lastNode, setLastNode] = useState<HTMLLIElement | null>(null)
  const setLastItem = useCallback((node: HTMLLIElement | null) => { lastItemRef.current = node; setLastNode(node) }, [])

  const applyCounts = useCallback((next: InboxCounts | null) => {
    countsRef.current = next
    setCounts(next)
  }, [])
  const applyFound = useCallback((next: ReadonlySet<InboxCategory>) => {
    foundRef.current = next
    setFound(next)
  }, [])
  const applyUnread = useCallback((next: number) => {
    unreadCountRef.current = next
    setUnread(next)
  }, [])

  const loadOlder = useCallback(async () => {
    const before = olderCursorRef.current
    if (!before || loadingOlderRef.current) return
    const revision = listRevisionRef.current
    const current = tabRef.current
    loadingOlderRef.current = true
    setLoadingOlder(true)
    try {
      const page = await api.get<InboxPage>(`/api/notifications/inbox${inboxQuery(SITE, current, eventId, { before })}`)
      if (revision !== listRevisionRef.current) return
      olderCursorRef.current = page.NextCursor || null
      setOlderCursor(page.NextCursor || null)
      setItems((previous) => {
        const known = new Set(previous.map((item) => item.ID))
        return orderForTab([...previous, ...(page.Items ?? []).filter((item) => !known.has(item.ID))], current)
      })
      setLoadFailure(null)
    } catch (cause) { setLoadFailure({ cause }) }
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
  }, [open, olderCursor, lastNode, items, loading, loadOlder])

  const refresh = useCallback((): Promise<Message[] | null> => {
    const revision = ++listRevisionRef.current
    const list = (tab: InboxTab) => api.get<InboxPage>(`/api/notifications/inbox${inboxQuery(SITE, tab, eventId)}`)
    // A failed look leaves the switcher as it was; the list's own failure shows in its place.
    const categories = (all: InboxPage) => findCategories(all, eventId).catch(() => foundRef.current)
    // The tab the person asked for, or "All" when the switcher does not hold it.
    let current = tabRef.current
    const read = async (): Promise<{ page: InboxPage; known: ReadonlySet<InboxCategory> | null }> => {
      if (current === "all") {
        const page = await list("all")
        return { page, known: await categories(page) }
      }
      // Another tab: "All" is read first only while the categories are not known.
      let known = foundRef.current
      let all: InboxPage | null = null
      if (!known) { all = await list("all"); known = await categories(all) }
      if (!known || switcherTabs(known, countsRef.current).includes(current)) {
        const page = await list(current)
        if (page?.Items?.length || !known) return { page, known }
        // The chosen category turned out empty.
        known = new Set([...known].filter((category) => category !== current))
        if (switcherTabs(known, countsRef.current).includes(current)) return { page, known }
        all = null
      }
      current = "all"
      return { page: all ?? await list("all"), known }
    }
    return read()
      .then(({ page, known }) => {
        if (revision !== listRevisionRef.current) return null
        const rows = page?.Items ?? []
        if (known) applyFound(known)
        if (current !== tabRef.current) {
          tabRef.current = current
          setTab(current)
        }
        olderCursorRef.current = page?.NextCursor || null
        setOlderCursor(page?.NextCursor || null)
        // An older refresh must not undo a successful read action.
        setItems((previous) => orderForTab(rows.map((item) => ({
          ...item,
          ReadAt: item.ReadAt ?? previous.find((entry) => entry.ID === item.ID)?.ReadAt ?? null,
        })), current))
        const readById = new Map(rows.map((item) => [item.ID, !isUnread(item)]))
        setPopIns((previous) => previous.filter((item) => !readById.get(item.ID)))
        rowsTabRef.current = current
        setLoadFailure(null)
        return rows
      })
      .catch((cause) => {
        if (revision !== listRevisionRef.current) return null
        // Rows of another tab never stand under this one: without its own rows the block shows the failure.
        if (rowsTabRef.current !== current) setItems([])
        setLoadFailure({ cause })
        return null
      })
      .finally(() => { if (revision === listRevisionRef.current) setLoading(false) })
  }, [eventId, applyFound])

  // The inbox follows the shared pulse: when its Cursor or Unread changes, ask for the news after the cursor we hold
  // (a baseline first), and keep asking while the answer is behind the pulse.
  useEffect(() => {
    if (!enabled) return
    let active = true
    let initialized = false
    let syncing = false
    let again = false
    let pulseCursor: string | null = null
    let seen: { Cursor: string; Unread: number } | null = null
    cursorRef.current = ""
    const round = async (): Promise<boolean> => {
      const since = initialized ? (cursorRef.current || INBOX_EMPTY_CURSOR) : ""
      const result = await api.get<InboxSince>(`/api/notifications/inbox${inboxQuery(SITE, "all", eventId, { since })}`)
      if (!active) return false
      const cursor = result.Cursor ?? ""
      cursorRef.current = cursor
      if (!initialized) {
        applyUnread(result.Unread)
        applyCounts(parseCounts(result.Counts))
        setOtherEvents(parseOtherEvents(result.OtherEventsCount))
        initialized = true
        // The list itself is read only when the window opens (openInbox → refresh).
        return cursor !== (pulseCursor ?? cursor)
      }
      const news = result.Items ?? []
      const fresh = news.filter(isUnread)
      const arrived = news.map((item) => item.Category).filter(isCategory)
      if (foundRef.current && arrived.some((category) => !foundRef.current?.has(category))) applyFound(new Set([...foundRef.current, ...arrived]))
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
      } else if (rowsTabRef.current === tabRef.current) {
        // A failed tab stays failed until its own list arrives.
        setLoadFailure(null)
      }
      if (!active) return false
      applyUnread(result.Unread)
      const nextCounts = parseCounts(result.Counts)
      if (nextCounts) applyCounts(nextCounts)
      if (result.OtherEventsCount !== undefined) setOtherEvents(parseOtherEvents(result.OtherEventsCount))
      if (poppable.length) setPopIns((previous) => [...previous, ...poppable.filter((item) => !previous.some((entry) => entry.ID === item.ID))])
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
      } catch (cause) {
        // A failed pulse sync shows only in an open window; the next pulse retries.
        if (active) { seen = null; if (openRef.current) { setLoadFailure({ cause }); setLoading(false) } }
      } finally {
        syncing = false
      }
    }
    const unsubscribe = subscribeInbox(eventId, (inbox) => {
      pulseCursor = inbox.Cursor
      if (initialized && seen && seen.Cursor === inbox.Cursor && seen.Unread === inbox.Unread) return
      seen = { Cursor: inbox.Cursor, Unread: inbox.Unread }
      void sync()
    })
    // After the user's own action or a read in another tab: pulse now; only a changed pulse then asks for news.
    syncNowRef.current = () => { pulseNow(eventId) }
    const onStorage = (change: StorageEvent) => { if (change.key === INBOX_READ_KEY) { syncNowRef.current(); if (openRef.current) void refresh() } }
    window.addEventListener("storage", onStorage)
    // A page that knows it changed the inbox (a test notification sent, a request decided there) says so.
    const onUpdated = () => { syncNowRef.current() }
    window.addEventListener(INBOX_UPDATED_EVENT, onUpdated)
    return () => {
      window.removeEventListener(INBOX_UPDATED_EVENT, onUpdated)
      active = false
      unsubscribe()
      syncNowRef.current = () => {}
      window.removeEventListener("storage", onStorage)
    }
  }, [refresh, applyCounts, applyFound, applyUnread, eventId, enabled])

  const selectTab = useCallback((next: InboxTab) => {
    tabRef.current = next
    setTab(next)
    // the rows on screen stay until the tab's own arrive: the block never flashes empty
    setOlderCursor(null)
    olderCursorRef.current = null
    setLoading(true)
    if (scrollAreaRef.current) scrollAreaRef.current.scrollTop = 0
    void refresh()
  }, [refresh])

  const openInbox = useCallback((next: boolean) => {
    openRef.current = next
    setOpen(next)
    // The chosen tab lives while the window is open; every open starts on "Requests" when some are open.
    if (!next) return
    setError(null)
    const initial = resolveDefaultTab(countsRef.current)
    if (initial === tabRef.current) void refresh()
    else selectTab(initial)
  }, [selectTab, refresh])

  useEffect(() => {
    const url = new URL(window.location.href)
    if (!enabled || !url.searchParams.has(OPEN_PARAM)) return
    // Opened after the effect (react-hooks/set-state-in-effect).
    const timer = window.setTimeout(() => {
      url.searchParams.delete(OPEN_PARAM)
      window.history.replaceState(window.history.state, "", url)
      openInbox(true)
    })
    return () => window.clearTimeout(timer)
  }, [openInbox, enabled])

  const anchor = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!enabled) return
    // Only one copy answers: the first that is on screen.
    const onOpen = (event: Event) => {
      if (event.defaultPrevented || anchor.current?.checkVisibility?.() === false) return
      event.preventDefault()
      openInbox(true)
    }
    window.addEventListener(INBOX_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(INBOX_OPEN_EVENT, onOpen)
  }, [openInbox, enabled])

  if (!enabled) return null

  // A window beside a sidebar trigger has no room beside it on a phone: there it opens under the trigger.
  const panelSide = side === "right" && typeof window !== "undefined" && window.innerWidth < 768 ? "bottom" : side

  const badge = bellCount(unread, counts)
  const badgeText = badge > 99 ? "99+" : badge > 0 ? String(badge) : ""
  const bell = bellLabel(unread, counts)
  const label = t(bell.key, bell.vars)
  const tabs = switcherTabs(found, counts)
  const tabHasUnread = items.some(isUnread) || (tab === "all" ? unread > 0 : tab !== "requests" && (counts?.[tab] ?? 0) > 0)

  // Tells the other tabs a message was read (functional storage: only with functional consent).
  function announceRead() {
    try {
      if (!canStore()) return
      const previous = window.localStorage.getItem(INBOX_READ_KEY)
      window.localStorage.setItem(INBOX_READ_KEY, previous === "1" ? "0" : "1")
    } catch { /* The pulse still synchronizes read state. */ }
  }

  async function markRead(item: Message): Promise<boolean> {
    if (!isUnread(item)) return true
    try {
      await api.patch(`/api/notifications/inbox/${encodeURIComponent(item.ID)}/read`)
      applyUnread(Math.max(0, unreadCountRef.current - 1))
      if (countsRef.current) applyCounts(countsAfterRead(countsRef.current, item))
      setItems((current) => current.map((entry) => entry.ID === item.ID ? { ...entry, ReadAt: new Date().toISOString() } : entry))
      setPopIns((current) => current.filter((entry) => entry.ID !== item.ID))
      announceRead()
      return true
    } catch {
      setError({ key: "inbox.readError" })
      return false
    }
  }

  // A link of this site is a client navigation (the page stays loaded); another site is a normal one.
  function followLink(item: Message, href: string) {
    const target = new URL(href, window.location.href)
    const go = async () => {
      if (!(await markRead(item))) return
      openInbox(false)
      if (opensInPlace(target)) router.push(target.pathname + target.search + target.hash)
      else window.location.assign(href)
    }
    if (target.origin === window.location.origin && target.pathname === window.location.pathname && target.search === window.location.search) void go()
    else guard(() => void go())
  }

  // "Resolved" closes a request for every recipient (§8.2). The row shows as resolved at once;
  // on a failure the list is refetched (the rollback) and the reason is shown.
  function resolve(item: Message) {
    setError(null)
    const now = new Date().toISOString()
    const previousCounts = countsRef.current
    const previousUnread = unreadCountRef.current
    setItems((list) => list.map((entry) => entry.ID === item.ID ? { ...entry, ResolvedAt: now, Resolution: "resolved", ReadAt: entry.ReadAt ?? now } : entry))
    if (countsRef.current) applyCounts(countsAfterResolve(countsRef.current, item))
    if (isUnread(item)) applyUnread(Math.max(0, unreadCountRef.current - 1))
    resolvesPendingRef.current += 1
    resolveQueueRef.current = resolveQueueRef.current.then(async () => {
      let failure: ActionError = null
      try {
        await api.post(`/api/notifications/inbox/${encodeURIComponent(item.ID)}/resolve`)
        announceRead()
      } catch (cause) {
        // Not found, not resolvable by hand, already resolved: show why, then the current state.
        failure = { cause }
      }
      resolvesPendingRef.current -= 1
      // The server's answer applies only when no newer change is waiting.
      if (failure || resolvesPendingRef.current === 0) await refresh()
      if (failure) {
        if (previousCounts) applyCounts(previousCounts)
        applyUnread(previousUnread)
        setError(failure)
      } else if (resolvesPendingRef.current === 0) syncNowRef.current()
    })
  }

  // "Read all" acts on the current tab only.
  async function readAll() {
    setError(null)
    const current = tab
    try {
      await api.patch(`/api/notifications/inbox/read-all${inboxQuery(SITE, current, eventId)}`)
      const now = new Date().toISOString()
      if (current === "all") {
        applyUnread(0)
        setPopIns([])
      }
      if (countsRef.current) applyCounts(countsAfterReadAll(countsRef.current, current))
      setItems((list) => list.map((item) => inTab(item, current) ? { ...item, ReadAt: item.ReadAt ?? now } : item))
      announceRead()
      // Category totals come from the server; a sync corrects the bell right away.
      if (current !== "all") syncNowRef.current()
    } catch {
      setError({ key: "inbox.readError" })
    }
  }

  function moveTab(keyEvent: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = tabs.length - 1
    const to = keyEvent.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : keyEvent.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
        : keyEvent.key === "Home" ? 0 : keyEvent.key === "End" ? last : null
    if (to === null) return
    keyEvent.preventDefault()
    selectTab(tabs[to])
    keyEvent.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus()
  }

  function resolvedLine(item: Message): string {
    const name = resolverName(item)
    return t(resolutionKey(item.Resolution, name !== ""), { name, time: formatInboxTime(item.ResolvedAt ?? "", new Date(), locale) })
  }

  const time = (value: string) => formatInboxTime(value, new Date(), locale)

  return <>
    {/* Tells whether this copy of the menu is on the screen. */}
    <span ref={anchor} className="sr-only" />
    <Popover.Root open={open} onOpenChange={openInbox}>
      {!trigger ? <Tooltip content={t("inbox.title")} below off={open}>
        <Popover.Trigger asChild>
          <button type="button" aria-label={label} className="ib-head ib-head-btn ib-head-bell">
            <Bell size={18} strokeWidth={2} aria-hidden="true" />
            {badgeText && <span className="ib-head-count">{badgeText}</span>}
          </button>
        </Popover.Trigger>
      </Tooltip> : <Popover.Trigger asChild>{trigger(label, badgeText)}</Popover.Trigger>}
      <Popover.Portal>
        <Popover.Content align={align} side={panelSide} sideOffset={side === "bottom" ? 20 : 8} collisionPadding={12} ref={panelRef} onCloseAutoFocus={closeFocus} aria-label={t("inbox.title")} className="ib-head ib-head-panel">
          <div className="ib-head-panel__head">
            <h2>{t("inbox.title")}</h2>
            <div>
              {/* only while there is something to read; the button goes with the click, so the panel takes the focus */}
              {tabHasUnread && <button type="button" onClick={() => { panelRef.current?.focus(); void readAll() }} className="ib-head-panel__all">{t("inbox.readAll")}</button>}
              <Popover.Close aria-label={t("inbox.close")} className="ib-head-x"><X size={16} aria-hidden="true" /></Popover.Close>
            </div>
          </div>
          <div className="ib-head-panel__rule">
            {tabs.length > 0 && <div role="tablist" aria-label={t("inbox.tabs")} className="ib-head-tabs">
              {tabs.map((value, index) => {
                const count = counts?.[value] ?? 0
                const selected = tab === value
                return <button key={value} type="button" role="tab" id={`inbox-tab-${value}`} aria-controls="inbox-tabpanel" aria-selected={selected} tabIndex={selected ? 0 : -1}
                  aria-label={count > 0 ? t(value === "requests" ? "inbox.tabCountRequests" : "inbox.tabCount", { name: t(`inbox.tab.${value}`), count }) : undefined}
                  onClick={() => { if (!selected) selectTab(value) }} onKeyDown={(keyEvent) => moveTab(keyEvent, index)}>
                  <span>{t(`inbox.tab.${value}`)}</span>
                  {count > 0 && <small aria-hidden="true">{count > 99 ? "99+" : count}</small>}
                </button>
              })}
            </div>}
          </div>
          {error && <p role="alert" className="ib-head-panel__error">{"key" in error ? t(error.key) : errorText(error.cause)}</p>}
          <div ref={scrollAreaRef} id="inbox-tabpanel" role={tabs.length ? "tabpanel" : undefined} aria-labelledby={tabs.length ? `inbox-tab-${tab}` : undefined} className="ib-head-panel__scroll">
            {/* loading, error and empty share one centered box of the same height, so nothing jumps */}
            {items.length === 0 ? <div className="ib-head-panel__state">{loading ? <Loader label={t("common.loading")} />
              : loadFailure ? <LoadFailed message={t("inbox.loadError")} error={loadFailure.cause} onRetry={() => { setLoading(true); void refresh() }} />
                : <InboxEmpty message={t(tab === "requests" ? "inbox.emptyRequests" : "inbox.empty")} />}</div>
              : <ul className="ib-head-list">{items.map((item, index) => {
                const href = safeHref(item.Link ?? "")
                const resolved = !!item.ResolvedAt
                const unreadItem = isUnread(item)
                const text = messageText(item, locale)
                return <li key={item.ID} ref={index === items.length - 1 ? setLastItem : undefined} className={href ? "is-linked" : undefined}>
                  <NotificationMessageCard
                    icon={item.Icon} tone={item.Tone} accentColor={item.AccentColor} title={text.title}
                    body={text.body ? <span dangerouslySetInnerHTML={{ __html: keepBrand(DOMPurify.sanitize(text.body, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] })) }} /> : undefined}
                    unread={unreadItem} needsAction={needsAction(item)} resolved={resolved} compact
                    timestamp={<span className="ib-head-list__meta">
                      {resolved
                        ? <Tooltip content={time(item.CreatedAt)}><span>{resolvedLine(item)}</span></Tooltip>
                        : <time dateTime={item.CreatedAt}>{time(item.CreatedAt)}</time>}
                      {!event && item.EventName && <span className="ib-head-list__event">{item.EventName}</span>}
                    </span>}
                    actions={href || unreadItem || canResolve(item) ? <>
                      {href ? <a href={href} data-manual-draft-navigation className="ib-head-link ib-head-link--lg ib-head-link--row" onClick={(click) => { click.preventDefault(); followLink(item, href) }}>{t("inbox.open")}</a>
                        : unreadItem ? <button type="button" className="ib-head-link" onClick={() => void markRead(item)}>{t("inbox.markRead")}</button> : null}
                      {canResolve(item) && <button type="button" className="ib-head-link" onClick={() => resolve(item)}><Check size={14} aria-hidden="true" />{t("inbox.resolve")}</button>}
                    </> : undefined}
                  />
                </li>
              })}</ul>}
            {loadingOlder && <div className="ib-head-panel__older"><Loader label={t("common.loading")} small /></div>}
          </div>
          {event && !event.thisSiteOnly && otherEvents > 0 && <a href={event.otherEventsHref} className="ib-head-panel__other cfg-main-only">
            {t("inbox.otherEvents", { count: otherEvents })}<ChevronRight size={16} aria-hidden="true" />
          </a>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
    {/* the live region is mounted before the first pop-in, so screen readers announce what arrives in it */}
    {clientReady && createPortal(<div className="ib-head-popins" aria-live="polite">
      {popIns.slice(0, 3).map((item) => <NotificationPopIn key={item.ID} message={item} onClose={() => setPopIns((current) => current.filter((entry) => entry.ID !== item.ID))} onAction={(href) => { const safe = safeHref(href); if (safe) followLink(item, safe) }} />)}
    </div>, document.body)}
  </>
}
