"use client";

import { useT } from "@/i18n/useT"
import {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode} from "react";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {Bell, ChevronLeft, ChevronRight, ClipboardList, FileText, Flag, Menu, Trophy, UsersRound, X} from "lucide-react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {getNavigationPages} from "@/api/navigationPages";
import {getPendingEventForms} from "@/api/participantEventForms";
import {useScrollMemory} from "./useScrollMemory";
import {STORAGE_TOWER_COLLAPSED} from "@/utils/storageKeys";
import {EventBrandLogo} from "./EventBrandLogo";
import {AccountMenu} from "./EventNavigation";
import {InboxButton} from "@/components/user-menus/InboxButton";
import {useEventOnly} from "./signin/useEventOnly";
import {VpnTowerItem} from "./vpn/EventVpn";
import {comparePageOrder} from "./content/pageNavigationOrder";
import {useDrawerContract} from "./manage/useDrawerContract";
import type {ParticipantContextValue} from "./ParticipantShell";
import {resultsHref} from "./results/resultsEntry";
import {eventStarted} from "./useLiveSchedule";
import {useStaffAccess} from "./useStaffAccess";
import {useAccountKey} from "./useAccountKey";
import {functionalAllowed} from "@/utils/consent";

const pad = (value: number) => String(value).padStart(2, "0");

// Time left until the finish while the event runs; nothing before the start, after the finish or without a finish.
export function towerClock(event: Pick<PublicEventInfo, "StartTime" | "FinishTime">, now: number): string | null {
    const start = Date.parse(event.StartTime);
    const finish = event.FinishTime ? Date.parse(event.FinishTime) : NaN;
    if (!Number.isFinite(finish) || now >= finish || (Number.isFinite(start) && now < start)) return null;
    const total = Math.floor((finish - now) / 1000);
    return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

function TowerClock({event}: {event: PublicEventInfo}) {
    const t = useT()
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);
    const time = towerClock(event, now);
    if (!time) return null;
    return <div className="ib-tower__live"><span className="ib-tower__clock" role="timer" aria-live="off" aria-label={t("tower.clock", {time})}>{time}</span></div>;
}

const collapsedListeners = new Set<() => void>();
// Without functional consent the choice is not stored: it lives for the visit.
let visitCollapsed: boolean | null = null;
function readCollapsed() {
    if (visitCollapsed !== null) return visitCollapsed;
    try { return window.localStorage.getItem(STORAGE_TOWER_COLLAPSED) === "1"; } catch { return false; }
}
function useCollapsed(): [boolean, (next: boolean) => void] {
    const value = useSyncExternalStore(listener => { collapsedListeners.add(listener); return () => { collapsedListeners.delete(listener); }; }, readCollapsed, () => false);
    const set = useCallback((next: boolean) => {
        const keep = functionalAllowed();
        visitCollapsed = keep ? null : next;
        try { if (keep) window.localStorage.setItem(STORAGE_TOWER_COLLAPSED, next ? "1" : "0"); } catch { visitCollapsed = next; }
        collapsedListeners.forEach(listener => listener());
    }, []);
    return [value, set];
}

// The participant's frame: the brand sidebar (the tower) and the page. On a phone the sidebar is an overlay
// that opens from under the top bar (AGENTS.md «Mobile menu»): the bar stays, the page behind is inert, and
// Esc, a tap outside or a link closes it.
export function ParticipantFrame({event, participant, children}: {event: PublicEventInfo; participant: ParticipantContextValue; children: ReactNode}) {
    const t = useT()
    const path = usePathname() ?? "";
    const eventOnly = useEventOnly();
    // another account starts its bell from nothing
    const account = useAccountKey();
    const [open, setOpen] = useState(false);
    const [collapsed, setCollapsed] = useCollapsed();
    const towerRef = useRef<HTMLElement>(null);
    const menuRef = useRef<HTMLButtonElement>(null);
    const mainRef = useRef<HTMLElement>(null);
    useScrollMemory(mainRef);
    const close = useCallback(() => setOpen(false), []);
    useDrawerContract({open, onClose: close, drawer: towerRef, opener: menuRef, behind: mainRef});
    useEffect(() => {
        if (!open) return;
        const outside = (pointer: PointerEvent) => {
            if (pointer.target instanceof Node && (towerRef.current?.contains(pointer.target) || menuRef.current?.contains(pointer.target))) return;
            // the notifications window and the account menu are drawn over the drawer, outside its box
            if (pointer.target instanceof Element && pointer.target.closest(".ib-head")) return;
            close();
        };
        const desktop = window.matchMedia?.("(min-width: 768px)");
        const onWide = () => { if (desktop?.matches) close(); };
        document.addEventListener("pointerdown", outside, true);
        desktop?.addEventListener?.("change", onWide);
        return () => {
            document.removeEventListener("pointerdown", outside, true);
            desktop?.removeEventListener?.("change", onWide);
        };
    }, [open, close]);
    const pages = useQuery({
        queryKey: ["event-navigation-pages", event.EventID, true],
        queryFn: () => getNavigationPages(event.EventID),
        retry: false, refetchOnWindowFocus: false,
    });
    // The forms of the person (the list of the forms page, shared with the form banner and window): no forms, no item;
    // the number counts only those that wait for this person.
    const forms = useQuery({
        queryKey: ["event-pending-forms", event.EventID],
        queryFn: () => getPendingEventForms(event.EventID),
        retry: false, staleTime: 30_000, refetchOnWindowFocus: true,
    });
    const formsWaiting = forms.data?.filter(item => item.State !== "submitted").length ?? 0;
    const organizerPages = useMemo(() => [...(pages.data ?? [])].sort(comparePageOrder), [pages.data]);
    const teamMode = participant.participantInfo.Participation === 1;
    const {staff} = useStaffAccess(event.EventID);
    const results = resultsHref(participant.participantInfo, {staff, started: eventStarted(event)});
    // An own results page that is already listed below keeps its own title and place.
    const resultsItem = results && !organizerPages.some(page => `/${page.Slug}` === results) ? results : null;
    const link = (href: string, label: string, icon: ReactNode, count = 0) => <Link className="ib-tower__item" href={href} aria-current={path === href || path.startsWith(`${href}/`) ? "page" : undefined} onClick={close}>{icon}<span className="ib-tower__label">{label}</span>{count > 0 && <span className="ib-tower__meta">{count}</span>}</Link>;
    return <div className={`ib-event-shell event-participant-shell${collapsed ? " is-collapsed" : ""}${open ? " is-drawer-open" : ""}`}>
        <div className="ib-event-shell__layout">
            <header className="ib-event-shell__mbar ib-mass ib-mass-waves">
                <button ref={menuRef} className="ib-event-shell__mbtn" type="button" aria-label={open ? t("nav.closeMenu") : t("nav.openMenu")} aria-expanded={open} aria-controls="event-tower" onClick={() => setOpen(value => !value)}>{open ? <X className="ib-icon" aria-hidden="true" /> : <Menu className="ib-icon" aria-hidden="true" />}</button>
                <span className="ib-event-shell__mname">{event.Name}</span>
                <MobileClock event={event} />
            </header>
            <aside id="event-tower" ref={towerRef} className="ib-tower ib-mass ib-mass-waves" aria-label={t("tower.menu")}>
                <div className="ib-tower__head">
                    <Link href="/" className="event-tower__brand" aria-label={t("nav.brand", {name: event.Name})} onClick={close}><EventBrandLogo event={event} className="ib-tower__crest" /></Link>
                    <div className="ib-tower__title"><b className="ib-tower__event">{event.Name}</b></div>
                    <button className="event-tower__collapse" type="button" aria-label={t(collapsed ? "tower.expand" : "tower.collapse")} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>{collapsed ? <ChevronRight className="ib-icon" aria-hidden="true" /> : <ChevronLeft className="ib-icon" aria-hidden="true" />}</button>
                </div>
                <TowerClock event={event} />
                <nav className="ib-tower__nav" aria-label={t("nav.sections")}>
                    {link("/challenges", t("nav.challenges"), <Flag className="ib-icon" aria-hidden="true" />)}
                    {resultsItem && link(resultsItem, t("nav.results"), <Trophy className="ib-icon" aria-hidden="true" />)}
                    <hr className="ib-tower__sep" />
                    {link("/participation", t(teamMode ? "tower.team" : "nav.participation"), <UsersRound className="ib-icon" aria-hidden="true" />)}
                    {!!forms.data?.length && link("/forms", t("forms.title"), <ClipboardList className="ib-icon" aria-hidden="true" />, formsWaiting)}
                    {organizerPages.map(page => <span key={page.Slug} className="event-tower__page">{link(`/${page.Slug}`, page.Title, <FileText className="ib-icon" aria-hidden="true" />)}</span>)}
                    <InboxButton key={account} side="right" align="start" event={{id: event.EventID, otherEventsHref: `${process.env.NEXT_PUBLIC_MAIN_SITE_URL}/?inbox`, thisSiteOnly: eventOnly}}
                        trigger={(label, badge) => <button type="button" aria-label={label} className="ib-tower__item">
                            <Bell className="ib-icon" aria-hidden="true" />
                            <span className="ib-tower__label">{t("tower.notifications")}</span>
                            {badge && <span className="ib-tower__meta">{badge}</span>}
                        </button>} />
                </nav>
                <div className="ib-tower__foot">
                    <VpnTowerItem />
                    <div className="ib-tower__me"><AccountMenu event={event} approved pinned theme tower={{team: participant.ownTeam?.Name ?? null}} /></div>
                </div>
            </aside>
            <main ref={mainRef} id="main" tabIndex={-1} className="ib-event-shell__main event-guest-main">{children}</main>
        </div>
        <button className="ib-event-shell__backdrop" type="button" tabIndex={-1} aria-label={t("nav.closeMenu")} onClick={close} />
    </div>;
}

function MobileClock({event}: {event: PublicEventInfo}) {
    const t = useT()
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);
    const time = towerClock(event, now);
    return time ? <span className="ib-event-shell__mclock" role="timer" aria-live="off" aria-label={t("tower.clock", {time})}>{time}</span> : null;
}
