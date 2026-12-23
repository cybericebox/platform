"use client";

// Categorized inbox (docs/INBOX-DESIGN.md §3, §8): a one-to-one copy of main-frontend's
// components/site/InboxButton.tsx; only imports and styling (src/styles/event-inbox.css) differ.

import {useCallback, useEffect, useRef, useState, useSyncExternalStore} from "react";
import {EventLoadError} from "@/components/event/EventLoadError";
import {createPortal} from "react-dom";
import DOMPurify from "isomorphic-dompurify";
import {Bell, Check, ChevronRight, X} from "lucide-react";
import {EmptyState} from "@/components/ui/EmptyState";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {getInbox, getInboxSince, markInboxAllRead, markInboxRead, resolveInboxRequest} from "@/api/inbox";
import {pulseNow, subscribePulse} from "@/utils/pulse";
import {apiErrorText} from "@/i18n/apiError";
import {t} from "@/i18n/t";
import {EventLoading} from "./EventLoading";
import {NotificationMessageCard} from "./NotificationMessageCard";
import {NotificationPopIn, popInDuration} from "./NotificationPopIn";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {
    INBOX_TABS, canResolve, countsAfterRead, countsAfterReadAll, countsAfterResolve, formatInboxTime, inTab, inboxQuery, isUnread, orderForTab,
    bellCount, bellLabel, safeHref, needsAction, parseCounts, parseOtherEvents, resolutionKey, resolveDefaultTab, resolverName,
    type InboxCounts, type InboxDefaultTab, type InboxMessage as Message, type InboxTab,
} from "./inboxModel";
import { keepBrand } from "@/i18n/brand"
import {STORAGE_INBOX_READ} from "@/utils/storageKeys";
import {useDraftNavigation} from "./manage/manualDraft";
import {useRouter} from "next/navigation";
import {internalPath} from "@/utils/internalPath";
import {functionalAllowed} from "@/utils/consent";

// A link here with ?inbox opens the dropdown on arrival (the event site's “N more in other events”).
const OPEN_PARAM = "inbox";
// Loop bound of one catch-up (50 items per answer).
const MAX_CATCH_UP = 20;
// Held when the baseline cursor is empty (an empty inbox): an empty `since` is only ever the very first baseline.
const EMPTY_CURSOR = "1970-01-01T00:00:00Z_00000000-0000-0000-0000-000000000000";
const held = (cursor: string) => cursor || EMPTY_CURSOR;

export type InboxButtonProps = {
    /** The participant sidebar: the trigger is a menu item «Notifications N» instead of the bell icon. */
    tower?: boolean;
    /** Tab shown on every open: landing "all", id "personal", admin/exercises "requestsIfOpen", event "all" (/manage: "requests"). */
    defaultTab?: InboxDefaultTab;
    /** Event-site mode: the list is scoped to this event, event labels are hidden, and other events' unread show as a footer link. */
    event?: {id: string; otherEventsHref: string; thisSiteOnly?: boolean};
};

function EventLabel({name}: {name?: string | null}) {
    if (!name) return null;
    return <span className="event-notifications__event">{name}</span>;
}

function resolvedLine(item: Message): string {
    const name = resolverName(item);
    return t(resolutionKey(item.Resolution, name !== ""), {name, time: formatInboxTime(item.ResolvedAt ?? "")});
}

export function InboxButton({defaultTab = "all", event, tower = false}: InboxButtonProps = {}) {
    const navigate = useDraftNavigation();
    const router = useRouter();
    const eventId = event?.id;
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<InboxTab>("all");
    const [items, setItems] = useState<Message[]>([]);
    const [popIns, setPopIns] = useState<Message[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [olderCursor, setOlderCursor] = useState<string | null>(null);
    const [unread, setUnread] = useState(0);
    // null = the backend has no categories yet: the dropdown shows only “All”.
    const [counts, setCounts] = useState<InboxCounts | null>(null);
    const [otherEvents, setOtherEvents] = useState(0);
    const [error, setError] = useState("");
    // Resolves go through one promise chain, so quick clicks never race; the list refetches once the chain is empty.
    const resolveQueue = useRef<Promise<void>>(Promise.resolve());
    const resolvesPending = useRef(0);
    const clientReady = useSyncExternalStore(() => () => {}, () => true, () => false);
    const cursorRef = useRef("");
    const unreadCountRef = useRef(0);
    const countsRef = useRef<InboxCounts | null>(null);
    const tabRef = useRef<InboxTab>("all");
    const olderCursorRef = useRef<string | null>(null);
    const loadingOlderRef = useRef(false);
    const listRevisionRef = useRef(0);
    const openRef = useRef(false);
    // A local change (resolve, read-all, another tab): pulse now; the pulse decides whether news are fetched.
    const pollNowRef = useRef<() => void>(() => {});
    const scrollAreaRef = useRef<HTMLDivElement | null>(null);
    const lastItemRef = useRef<HTMLLIElement | null>(null);
    const lastItemID = items[items.length - 1]?.ID;

    const applyCounts = useCallback((next: InboxCounts | null) => {
        countsRef.current = next;
        setCounts(next);
    }, []);

    const loadOlder = useCallback(async () => {
        const before = olderCursorRef.current;
        if (!before || loadingOlderRef.current) return;
        const revision = listRevisionRef.current;
        const current = tabRef.current;
        loadingOlderRef.current = true;
        setLoadingOlder(true);
        try {
            const page = await getInbox(inboxQuery(current, eventId, {before}));
            if (revision !== listRevisionRef.current) return;
            olderCursorRef.current = page.NextCursor;
            setOlderCursor(page.NextCursor);
            setItems(previous => {
                const known = new Set(previous.map(item => item.ID));
                return orderForTab([...previous, ...page.Items.filter(item => !known.has(item.ID))], current);
            });
            setError("");
        } catch { setError(t("inbox.loadError")); }
        finally { loadingOlderRef.current = false; setLoadingOlder(false); }
    }, [eventId]);

    useEffect(() => {
        const area = scrollAreaRef.current;
        const last = lastItemRef.current;
        if (!open || !olderCursor || loading || !area || !last || typeof IntersectionObserver === "undefined") return;
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) void loadOlder();
        }, {root: area});
        observer.observe(last);
        return () => observer.disconnect();
    }, [open, olderCursor, lastItemID, loading, loadOlder]);

    const refresh = useCallback((clearOnError = false): Promise<Message[] | null> => {
        const revision = ++listRevisionRef.current;
        const current = tabRef.current;
        return getInbox(inboxQuery(current, eventId))
            .then(page => {
                if (revision !== listRevisionRef.current) return null;
                const list = page.Items;
                olderCursorRef.current = page.NextCursor;
                setOlderCursor(page.NextCursor);
                // An older refresh must not undo a successful read action.
                setItems(previous => orderForTab(list.map(item => ({
                    ...item,
                    ReadAt: item.ReadAt ?? previous.find(entry => entry.ID === item.ID)?.ReadAt ?? null,
                })), current));
                const readById = new Map(list.map(item => [item.ID, !isUnread(item)]));
                setPopIns(previous => previous.filter(item => !readById.get(item.ID)));
                setError("");
                return list;
            })
            .catch(() => {
                // After a tab switch the kept items belong to the other tab: on failure they must go.
                if (clearOnError && revision === listRevisionRef.current) setItems([]);
                setError(t("inbox.loadError"));
                return null;
            })
            .finally(() => { if (revision === listRevisionRef.current) setLoading(false); });
    }, [eventId]);

    useEffect(() => {
        let active = true;
        let initialized = false;
        let syncing = false;
        let pending: {Cursor: string} | null | undefined;
        const scope = eventId ?? "";
        // Catches up with the inbox: `since=<last cursor>` (a baseline first), again while the answer's
        // cursor still differs from the pulse cursor (`target`; null = one local catch-up).
        const sync = async (target: {Cursor: string} | null) => {
            if (!active) return;
            if (syncing) { pending = target; return; }
            syncing = true;
            try {
                for (let step = 0; active && step < MAX_CATCH_UP; step++) {
                    const since = initialized ? cursorRef.current : "";
                    const result = await getInboxSince(eventId, since);
                    if (!active) return;
                    cursorRef.current = held(result.Cursor);
                    if (!initialized) {
                        unreadCountRef.current = result.Unread;
                        setUnread(result.Unread);
                        applyCounts(parseCounts(result.Counts));
                        setOtherEvents(parseOtherEvents(result.OtherEventsCount));
                        initialized = true;
                        // The list itself is read only when the dropdown opens (openInbox → refresh).
                    } else {
                        const fresh = result.Items.filter(isUnread);
                        if (openRef.current && result.Items.length) {
                            const current = tabRef.current;
                            setItems(previous => {
                                const known = new Set(previous.map(item => item.ID));
                                const added = result.Items.filter(item => !known.has(item.ID) && inTab(item, current)).reverse();
                                return added.length ? orderForTab([...added, ...previous], current) : previous;
                            });
                        }
                        let poppable = fresh.filter(item => popInDuration(item.AutoDismissMs) > 0);
                        if (result.Unread !== unreadCountRef.current + fresh.length && openRef.current) {
                            const latest = await refresh();
                            poppable = latest ? poppable.filter(item => latest.some(entry => entry.ID === item.ID && isUnread(entry))) : [];
                        } else {
                            setError("");
                        }
                        unreadCountRef.current = result.Unread;
                        setUnread(result.Unread);
                        const nextCounts = parseCounts(result.Counts);
                        if (nextCounts) applyCounts(nextCounts);
                        if (result.OtherEventsCount !== undefined) setOtherEvents(parseOtherEvents(result.OtherEventsCount));
                        if (active && poppable.length) setPopIns(previous => [...previous, ...poppable.filter(item => !previous.some(entry => entry.ID === item.ID))]);
                    }
                    if (!target || held(result.Cursor) === held(target.Cursor) || (initialized && held(result.Cursor) === since) || (since !== "" && result.Items.length === 0)) break;
                }
            } catch {
                if (active) { setError(t("inbox.loadError")); setLoading(false); }
            } finally {
                syncing = false;
                if (pending !== undefined && active) { const next = pending; pending = undefined; queueMicrotask(() => { void sync(next); }); }
            }
        };
        const onPulse = (pulse: {Inbox: {Cursor: string; Unread: number} | null}) => {
            const inbox = pulse.Inbox;
            if (!inbox) return;
            if (!initialized || held(inbox.Cursor) !== cursorRef.current || inbox.Unread !== unreadCountRef.current) void sync(inbox);
        };
        const unsubscribe = subscribePulse(scope, onPulse);
        // A local change asks the shared pulse; only a moved cursor or unread count then fetches news.
        const catchUp = () => { pulseNow(scope); };
        pollNowRef.current = catchUp;
        const onUpdated = () => { if (document.visibilityState !== "hidden" && initialized) catchUp(); };
        window.addEventListener("cybericebox:inbox-updated", onUpdated);
        const onStorage = (storageEvent: StorageEvent) => { if (storageEvent.key === STORAGE_INBOX_READ) { onUpdated(); if (openRef.current) void refresh(); } };
        window.addEventListener("storage", onStorage);
        return () => {
            active = false;
            pollNowRef.current = () => {};
            unsubscribe();
            window.removeEventListener("cybericebox:inbox-updated", onUpdated);
            window.removeEventListener("storage", onStorage);
        };
    }, [refresh, applyCounts, eventId]);

    const selectTab = useCallback((next: InboxTab) => {
        tabRef.current = next;
        setTab(next);
        // The previous items stay until the new tab's arrive: the list never flashes the loader.
        scrollAreaRef.current?.scrollTo({top: 0});
        void refresh(true);
    }, [refresh]);

    const openInbox = useCallback((next: boolean) => {
        openRef.current = next;
        setOpen(next);
        // The chosen tab lives while the dropdown is open; every open starts on the app's default.
        if (!next) return;
        const initial = resolveDefaultTab(defaultTab, countsRef.current);
        if (initial === tabRef.current) void refresh();
        else selectTab(initial);
    }, [defaultTab, selectTab, refresh]);

    useEffect(() => {
        const url = new URL(window.location.href);
        if (!url.searchParams.has(OPEN_PARAM)) return;
        // After mount, not during the effect (react-hooks/set-state-in-effect).
        const timer = window.setTimeout(() => {
            url.searchParams.delete(OPEN_PARAM);
            window.history.replaceState(window.history.state, "", url);
            openInbox(true);
        });
        return () => window.clearTimeout(timer);
    }, [openInbox]);

    const badge = bellCount(unread, counts);
    const bell = bellLabel(unread, counts);
    const label = t(bell.key, bell.vars);
    const tabs = counts ? INBOX_TABS : [];
    const tabHasUnread = items.some(isUnread) || (tab === "all" ? unread > 0 : tab !== "requests" && (counts?.[tab] ?? 0) > 0);

    function announceRead() {
        try {
            // The signal to other tabs is a functional entry: without consent they learn on the next pulse.
            if (!functionalAllowed()) return;
            const previous = window.localStorage.getItem(STORAGE_INBOX_READ);
            window.localStorage.setItem(STORAGE_INBOX_READ, previous === "1" ? "0" : "1");
        } catch { /* Polling still synchronizes read state. */ }
    }

    async function markRead(item: Message): Promise<boolean> {
        if (!isUnread(item)) return true;
        try {
            await markInboxRead(item.ID);
            unreadCountRef.current = Math.max(0, unreadCountRef.current - 1);
            setUnread(unreadCountRef.current);
            if (countsRef.current) applyCounts(countsAfterRead(countsRef.current, item));
            setItems(current => current.map(entry => entry.ID === item.ID ? {...entry, ReadAt: new Date().toISOString()} : entry));
            setPopIns(current => current.filter(entry => entry.ID !== item.ID));
            announceRead();
            return true;
        } catch {
            setError(t("inbox.readError"));
            return false;
        }
    }

    async function performFollowLink(item: Message, href: string) {
        if (!(await markRead(item))) return;
        openInbox(false);
        // on this event's own site the page opens in place; anywhere else is a normal load
        const path = internalPath(href);
        if (path) router.push(path);
        else window.location.assign(href);
    }
    function followLink(item: Message, href: string) {
        const target = new URL(href, window.location.href);
        if (target.origin === window.location.origin && target.pathname === window.location.pathname && target.search === window.location.search) void performFollowLink(item, href);
        else navigate(() => void performFollowLink(item, href));
    }

    // “Resolved” closes a “Lab went down” request for every recipient (§8.2). The row shows as resolved at once;
    // on a failure the list is refetched (the rollback) and the reason is shown.
    function resolve(item: Message) {
        setError("");
        const now = new Date().toISOString();
        const previousCounts = countsRef.current;
        const previousUnread = unreadCountRef.current;
        setItems(list => list.map(entry => entry.ID === item.ID ? {...entry, ResolvedAt: now, Resolution: "resolved", ReadAt: entry.ReadAt ?? now} : entry));
        if (countsRef.current) applyCounts(countsAfterResolve(countsRef.current, item));
        if (isUnread(item)) {
            unreadCountRef.current = Math.max(0, unreadCountRef.current - 1);
            setUnread(unreadCountRef.current);
        }
        resolvesPending.current += 1;
        resolveQueue.current = resolveQueue.current.then(async () => {
            let failure = "";
            try {
                await resolveInboxRequest(item.ID);
                announceRead();
            } catch (err) {
                // 30217 not found, 20218 not resolvable by hand, 70219 already resolved: show why, then the current state.
                failure = apiErrorText(err);
            }
            resolvesPending.current -= 1;
            // The server's answer applies only when no newer change is waiting.
            if (failure || resolvesPending.current === 0) await refresh();
            if (failure) {
                // Rollback of the counters; the refetch above restored the row.
                if (previousCounts) applyCounts(previousCounts);
                unreadCountRef.current = previousUnread;
                setUnread(previousUnread);
                setError(failure);
            } else if (resolvesPending.current === 0) pollNowRef.current();
        });
    }

    // “Mark as read” acts on the current tab only.
    async function readAll() {
        setError("");
        const current = tab;
        try {
            await markInboxAllRead(inboxQuery(current, eventId));
            const now = new Date().toISOString();
            if (current === "all") {
                unreadCountRef.current = 0;
                setUnread(0);
                setPopIns([]);
            }
            if (countsRef.current) applyCounts(countsAfterReadAll(countsRef.current, current));
            setItems(list => list.map(item => inTab(item, current) ? {...item, ReadAt: item.ReadAt ?? now} : item));
            announceRead();
            // Category totals come from the server; the poll corrects the bell right away.
            if (current !== "all") pollNowRef.current();
        } catch {
            setError(t("inbox.readError"));
        }
    }

    const emptyMessage = tab === "requests" ? t("inbox.emptyRequests") : t("inbox.empty");

    return <>
        <Popover open={open} onOpenChange={openInbox}>
            <PopoverTrigger asChild>
                {tower ? <button type="button" aria-label={label} className="ib-tower__item">
                    <Bell className="ib-icon" aria-hidden="true" />
                    <span className="ib-tower__label">{t("tower.notifications")}</span>
                    {badge > 0 && <span className="ib-tower__meta">{badge > 99 ? "99+" : badge}</span>}
                </button> : <button type="button" aria-label={label} className="event-navbar__icon event-notifications__trigger">
                    <Bell size={18} aria-hidden="true" />
                    {badge > 0 && <span className="event-notifications__count">{badge > 99 ? "99+" : badge}</span>}
                </button>}
            </PopoverTrigger>
            <PopoverContent align={tower ? "start" : "end"} side={tower ? "right" : "bottom"} sideOffset={tower ? 8 : 20} collisionPadding={12} aria-label={t("inbox.title")} className="event-notifications__panel">
                <div className="event-notifications__head">
                    <h2><span className="event-notifications__sr-only">{t("inbox.title")}</span><Bell size={20} aria-hidden="true" /></h2>
                    <div>
                        <button type="button" disabled={!tabHasUnread} onClick={() => void readAll()}>{t("inbox.readAll")}</button>
                        <button className="event-notifications__icon-btn" type="button" aria-label={t("inbox.close")} onClick={() => openInbox(false)}><X size={16} /></button>
                    </div>
                </div>
                {/* The segmented control of the catalog's “Scope” switch (exercises-frontend). */}
                {tabs.length > 0 && <div className="event-notifications__tabs-wrap">
                    <div role="tablist" aria-label={t("inbox.tabs")} className="event-notifications__tabs">
                        {tabs.map(value => {
                            const count = counts?.[value] ?? 0;
                            const selected = tab === value;
                            return <button key={value} type="button" role="tab" id={`inbox-tab-${value}`} aria-controls="inbox-tabpanel" aria-selected={selected}
                                aria-label={count > 0 ? t(value === "requests" ? "inbox.tabCountRequests" : "inbox.tabCount", {name: t(`inbox.tab.${value}`), count}) : undefined}
                                onClick={() => { if (!selected) selectTab(value); }}>
                                <span className="event-notifications__tab-name">{t(`inbox.tab.${value}`)}</span>
                                {count > 0 && <span aria-hidden="true" className="event-notifications__tab-count">{count > 99 ? "99+" : count}</span>}
                            </button>;
                        })}
                    </div>
                </div>}
                {error && items.length > 0 && <p role="alert" className="event-notifications__error">{error}</p>}
                <div ref={scrollAreaRef} id="inbox-tabpanel" role={tabs.length ? "tabpanel" : undefined} aria-labelledby={tabs.length ? `inbox-tab-${tab}` : undefined} className="event-notifications__scroll">
                    {/* loading and empty share one centered box of the same height, so nothing jumps */}
                    {loading ? <EventLoading compact label={t("common.loading")} /> : items.length === 0 ? error ? <EventLoadError compact message={error} onRetry={() => { void refresh() }} /> : <EmptyState compact message={emptyMessage} /> : <ul className="event-notifications__list">{items.map((item, index) => {
                        const href = safeHref(item.Link ?? "");
                        const resolved = !!item.ResolvedAt;
                        const unreadItem = isUnread(item);
                        return <li key={item.ID} ref={index === items.length - 1 ? lastItemRef : undefined} className={[resolved ? "is-resolved" : "", href ? "is-linked" : ""].filter(Boolean).join(" ") || undefined}>
                            <NotificationMessageCard
                                icon={item.Icon} tone={item.Tone} accentColor={item.AccentColor} title={item.Title}
                                body={item.Body ? <span dangerouslySetInnerHTML={{__html: keepBrand(DOMPurify.sanitize(item.Body, {ALLOWED_TAGS: [], ALLOWED_ATTR: []}))}} /> : undefined}
                                unread={unreadItem} needsAction={needsAction(item)} compact
                                timestamp={<span className="event-notifications__meta">
                                    {resolved
                                        ? <EventTooltip content={formatInboxTime(item.CreatedAt)}>{id => <span aria-describedby={id}>{resolvedLine(item)}</span>}</EventTooltip>
                                        : <time dateTime={item.CreatedAt}>{formatInboxTime(item.CreatedAt)}</time>}
                                    {!event && <EventLabel name={item.EventName} />}
                                </span>}
                                actions={href || unreadItem || canResolve(item) ? <>
                                    {href ? <a href={href} data-manual-draft-navigation onClick={clickEvent => { clickEvent.preventDefault(); followLink(item, href); }}>{t("inbox.open")}</a> : unreadItem ? <button type="button" onClick={() => void markRead(item)}>{t("inbox.markRead")}</button> : null}
                                    {canResolve(item) && <button type="button" className="event-notifications__resolve" onClick={() => resolve(item)}>
                                        <Check size={14} aria-hidden="true" />{t("inbox.resolve")}
                                    </button>}
                                </> : undefined}
                            />
                        </li>;
                    })}</ul>}
                    {loadingOlder && <div className="event-notifications__older"><EventLoading compact label={t("common.loading")} /></div>}
                </div>
                {event && !event.thisSiteOnly && otherEvents > 0 && <a href={event.otherEventsHref} className="event-notifications__other cfg-main-only">
                    {t("inbox.otherEvents", {count: otherEvents})}<ChevronRight size={16} aria-hidden="true" />
                </a>}
            </PopoverContent>
        </Popover>
        {clientReady && createPortal(<div className="event-notifications__popins" aria-live="polite">
            {popIns.slice(0, 3).map(item => <NotificationPopIn key={item.ID} message={item} onClose={() => setPopIns(current => current.filter(entry => entry.ID !== item.ID))} onAction={href => { const safe = safeHref(href); if (safe) void followLink(item, safe); }} />)}
        </div>, document.body)}
    </>;
}
