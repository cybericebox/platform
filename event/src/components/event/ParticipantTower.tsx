"use client";

import {InsideContext} from "./insideFrame";
import { useT } from "@/i18n/useT"
import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useQueries, useQuery} from "@tanstack/react-query";
import {Bell, Calendar, ClipboardList, Coffee, FileText, Flag, Hourglass, Menu, Snowflake, Trophy, UserRound, UsersRound, X, type LucideIcon, Settings} from "lucide-react";
import {SideMenu, type SideItem} from "@ui/side-menu/SideMenu";
import "@ui/user-menus/user-menus.css";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {getNavigationPages} from "@/api/navigationPages";
import {getPendingEventForms} from "@/api/participantEventForms";
import {useScrollMemory} from "./useScrollMemory";
import {HoverTooltip} from "@host/components/ui/hover-tooltip";
import {towerClock, towerClockShort} from "./PageClock";
export {towerClock, towerClockShort};
import {STORAGE_TOWER_COLLAPSED} from "@/utils/storageKeys";
import {EventBrandLogo} from "./EventBrandLogo";
import {AccountMenu} from "./EventNavigation";
import {InboxButton} from "@ui/user-menus/InboxButton";
import {useEventOnly} from "./signin/useEventOnly";
import {useEventVpn, VpnConnectionIcon, vpnConnectionState} from "./vpn/EventVpn";
import {useMediaQuery} from "@/utils/useMediaQuery";
import {comparePageOrder} from "./content/pageNavigationOrder";
import {useDrawerContract} from "./manage/useDrawerContract";
import type {ParticipantContextValue} from "./ParticipantShell";
import {resultsHref} from "./results/resultsEntry";
import {eventStarted} from "./useLiveSchedule";
import {useStaffAccess} from "./useStaffAccess";
import {useBreakUntil, useRunningPart} from "./useBreak";
import "./sideHead.css";
import {TimeLabel} from "./TimeLabel";
import {pageAwaits} from "./BlockingPageConfirm";
import {useParticipationStats} from "./participation/useParticipationStats";
import {useAccountKey} from "./useAccountKey";
import {useParticipantPreview} from "./ParticipantPreview";
import {DemoEntry} from "./ViewAsEntry";
import {useDemoBlocking} from "./demoGates";
import {DemoInbox} from "./DemoInbox";
import {useManageAccess} from "./useManageAccess";

// Where the event stands, in the head of the menu and in the bar of a phone: what is counted and the time left.
// During a break (`until`) the clock counts to the next part: one time on the screen, not two. Before the start and
// during a break the tasks page counts in its own picture (`counted`), so the frame stays silent there.
const STATE_ICONS = {start: Calendar, end: Hourglass, break: Coffee, finished: Flag};
// `ended` is the part that stands beside the logo, under the name: only the word of a finished event, as in the panel.
function Clock({event, className, short = false, labelled = false, until = null, counted = false, part = null, ended = false}: {event: PublicEventInfo; className: string; short?: boolean; labelled?: boolean; until?: string | null; counted?: boolean; part?: {end: string; number: number | null; name?: string} | null; ended?: boolean}) {
    const t = useT()
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);
    const finished = !!event.FinishTime && now >= Date.parse(event.FinishTime);
    const state = finished ? "finished" : until ? "break" : now < Date.parse(event.StartTime) ? "start" : "end";
    if (counted && (state === "start" || state === "break")) return null;
    // While one of several parts runs, its end is what is counted; so is the end of the only part of an event without one.
    const running = state === "end" && part && (part.number !== null || !event.FinishTime) ? part : null;
    const span = state === "start" ? {StartTime: new Date(0).toISOString(), FinishTime: event.StartTime}
        : until ? {StartTime: event.StartTime, FinishTime: until}
        : running ? {StartTime: event.StartTime, FinishTime: running.end} : event;
    const time = towerClock(span, now);
    if (ended) return finished && !time ? <small className={className}>{t("tower.state.finished")}</small> : null;
    if (!time) return null;
    const partName = running?.number ? running.name || t("manage.stages.partN", {n: running.number}) : null;
    const label = !time ? "" : partName ? t("time.partLeftAria", {part: partName, time}) : t(state === "break" ? "time.breakLeftAria" : state === "start" ? "tower.clock.start" : "tower.clock", {time});
    // The folded menu has room for a few characters: the whole time is in the tooltip.
    if (short) return <HoverTooltip text={label} side="right"><span className={className} role="timer" tabIndex={0} aria-live="off" aria-label={label}>{towerClockShort(span, now)}</span></HoverTooltip>;
    const clock = <span className={className} role="timer" aria-live="off" aria-label={label}>{time}</span>;
    if (!labelled) return clock;
    const Icon = STATE_ICONS[state];
    return <span className="event-side-head__status"><span className="event-side-head__state"><Icon aria-hidden="true" /><TimeLabel name={partName} label={partName ? t("time.partLeft", {part: partName}) : state === "break" ? t("time.breakLeft") : t(`tower.state.${state}`)} /></span>{clock}</span>;
}

// The main way back of the staff; its name shows beside the icon in the folded menu only.
function BackToSettings({onClick}: {onClick: () => void}) {
    const t = useT()
    return <HoverTooltip className="w-full" side="right" text={t("tower.backToPanel.tip")}><Link className="ib-admin-side__item event-side-settings" href="/manage" onClick={onClick}>
                        <Settings aria-hidden="true" /><span className="ib-admin-side__label">{t("tower.backToPanel")}</span>
                    </Link></HoverTooltip>;
}

// The participant's frame: the brand sidebar (the tower) and the page. On a phone the sidebar is an overlay
// that opens from under the top bar (AGENTS.md «Mobile menu»): the bar stays, the page behind is inert, and
// Esc, a tap outside or a link closes it.
// Staff without a participation of their own get the same menu (participant is null), with the way back to the panel.
export function ParticipantFrame({event, participant, children}: {event: PublicEventInfo; participant: ParticipantContextValue | null; children: ReactNode}) {
    const preview = useParticipantPreview(event.EventID);
    const t = useT()
    const path = usePathname() ?? "";
    const eventOnly = useEventOnly();
    // another account starts its bell from nothing
    const account = useAccountKey();
    const [open, setOpen] = useState(false);
    // A wide screen has no top bar: all of it stands in the side menu. A phone keeps the bar.
    const desktop = useMediaQuery("(min-width: 768px)", false);
    const menuSide = useRef<HTMLElement>(null);
    const menuRef = useRef<HTMLButtonElement>(null);
    const mainRef = useRef<HTMLElement>(null);
    useScrollMemory(mainRef);
    const close = useCallback(() => setOpen(false), []);
    useDrawerContract({open: open && !desktop, onClose: close, drawer: menuSide, opener: menuRef, behind: mainRef});
    const vpn = useEventVpn();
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
        enabled: !!participant && !preview.active, retry: false, staleTime: 30_000, refetchOnWindowFocus: true,
    });
    const formsWaiting = forms.data?.filter(item => item.State !== "submitted").length ?? 0;
    const organizerPages = useMemo(() => [...(pages.data ?? [])].sort(comparePageOrder), [pages.data]);
    const source = participant?.participantInfo ?? event;
    const teamMode = source.Participation === 1;
    // A page that waits for this person's consent carries a dot (the same question the page itself asks).
    const awaiting = useQueries({queries: organizerPages.map(page => ({
        queryKey: ["event-page-awaits", event.EventID, page.Slug], queryFn: () => pageAwaits(event.EventID, page.Slug),
        enabled: !!participant && !preview.active, retry: false, staleTime: 300_000, refetchOnWindowFocus: false,
    }))});
    const demoWaits = useDemoBlocking(event.EventID);
    // The results are frozen for the participants: a snowflake at their item.
    const own = useParticipationStats(event.EventID, {preview: false, enabled: !!participant && !preview.active && (!teamMode || !!participant.ownTeam), quiet: !eventStarted(event)}).stats?.Frozen;
    // The participation tells it, before an agreement too; the own solves only where a server does not say it there.
    const frozen = !preview.active && (participant?.participantInfo.ResultsFrozen ?? own) === true;
    const access = useStaffAccess(event.EventID);
    const manage = useManageAccess(event.EventID);
    // The menu comes whole: until the organisers' pages, the person's forms and the staff right are known it has no
    // items, so none appears (or pushes the others) after the first drawing.
    const menuReady = !pages.isLoading && !forms.isLoading && !manage.pending;
    // Looked at as someone else, the menu is theirs: no staff corner.
    const staff = access.staff && !preview.active;
    const breakUntil = useBreakUntil(event.EventID, {participant: !!participant?.ownTeam?.Formed, staff: access.staff, started: eventStarted(event)});
    const part = useRunningPart(event.EventID, {participant: !!participant?.ownTeam?.Formed, staff: access.staff, started: eventStarted(event)});
    const results = resultsHref(source, {staff, started: preview.active || eventStarted(event)});
    // An own results page that is already listed below keeps its own title and place.
    const resultsItem = results && !organizerPages.some(page => `/${page.Slug}` === results) ? results : null;
    const item = (href: string, label: string, icon: LucideIcon, extra: Partial<SideItem> = {}): SideItem => ({href, label, icon, current: path === href || path.startsWith(`${href}/`), ...extra});
    // Without a team there are no tasks yet: the menu starts at what the person has.
    const noTeam = !!participant && teamMode && !participant.ownTeam;
    const items: SideItem[] = [
        ...(noTeam ? [] : [item("/challenges", t("nav.challenges"), Flag)]),
        ...(resultsItem ? [item(resultsItem, t("nav.results"), Trophy, {trail: frozen ? <span className="event-side-frozen" role="img" aria-label={t("tower.resultsFrozen")}><Snowflake aria-hidden="true" /></span> : undefined})] : []),
    ];
    if (items.length) items[items.length - 1].dividerAfter = true;
    // One page about one's own part, always there, for the staff too (what they have no part in shows a sample): the
    // team and «me» are its tabs.
    const teamWaits = !!participant && teamMode && (!participant.ownTeam || participant.ownTeam.Admitted === false);
    const mine = item(teamMode ? "/team" : "/profile", t("participation.my.title"), teamMode ? UsersRound : UserRound,
        {trail: teamWaits ? <span className="event-side-dot" aria-label={t("participation.missing.badge")} role="img" /> : undefined});
    items.push({...mine, current: ["/team", "/profile"].some(href => path === href || path.startsWith(`${href}/`))});
    items[items.length - 1].dividerAfter = !!forms.data?.length || organizerPages.length > 0;
    if (forms.data?.length) items.push(item("/forms", t("forms.title"), ClipboardList, {trail: formsWaiting > 0 ? <span className="ib-admin-side__count">{formsWaiting}</span> : undefined}));
    organizerPages.forEach((page, index) => items.push(item(`/${page.Slug}`, page.Title, FileText, {overflowTip: page.Title,
        trail: awaiting[index]?.data && !awaiting[index].data.agreedAt || demoWaits.some(item => item.Slug === page.Slug) ? <span className="event-side-dot" role="img" aria-label={t("tower.consentNeeded")} /> : undefined})));
    const vpnState = vpnConnectionState(vpn.ready, vpn.connected);
    return <div className={`ib-admin-shell event-participant-shell${open ? " is-drawer-open" : ""}`}>
        <div className="ib-admin-shell__layout">
            <SideMenu
                asideRef={menuSide}
                modal={open && !desktop}
                className="ib-mass"
                ariaLabel={t("tower.menu")}
                navLabel={t("nav.sections")}
                // Who is inside has no way to the main page: it is for those who do not take part.
                head={<div className="event-manage-brand">
                    <EventBrandLogo event={event} className="ib-admin-side__crest" />
                    <div className="ib-admin-side__title"><b data-overflow-tip={event.Name}>{event.Name}</b><Clock event={event} until={breakUntil} part={part} className="event-side-head__ended" ended /></div>
                </div>}
                // Only the big countdown stands under the row.
                headUnder={folded => <>
                    {/* On the folded menu the time stays, small: a narrow screen has no other place for it. */}
                    <Clock event={event} until={breakUntil} part={part} counted={path === "/challenges" || path.startsWith("/challenges/")} short={folded} labelled={!folded} className={folded ? "event-side-head__clock is-small" : "event-side-head__clock"} />
                </>}
                items={menuReady ? items : []}
                pathname={path}
                // The same bottom as in the panel: viewing as a participant, under a line the way back to the panel, under
                // another the VPN, the inbox and the account.
                ruledFoot
                foot={staff && <>
                    <DemoEntry eventID={event.EventID} registration={event.Registration} keys={manage.data?.Keys} canManage={!!manage.data?.CanManage} />
                    <hr className="ib-admin-side__line" />
                    <BackToSettings onClick={close} />
                </>}
                back={null}
                account={<>
                    {vpn.available && <button type="button" className={`ib-admin-side__item event-side-vpn is-${vpnState}`} onClick={() => { close(); vpn.openVpn(); }}>
                        <VpnConnectionIcon ready={vpn.ready} connected={vpn.connected} />
                        <span className="ib-admin-side__label">{t(vpn.connected === true ? "nav.pin.vpn" : "tower.vpnOff")}</span>
                    </button>}
                    {/* The organiser's own inbox names real people: the demonstration's is empty. */}
                    {preview.active ? <DemoInbox /> : <InboxButton key={account} side="right" align="end" event={{id: event.EventID, otherEventsHref: `${process.env.NEXT_PUBLIC_MAIN_SITE_URL}/?inbox`, thisSiteOnly: eventOnly}}
                        trigger={(label, badge) => <button type="button" aria-label={label} className="ib-admin-side__item">
                            <Bell aria-hidden="true" /><span className="ib-admin-side__label">{t("inbox.title")}</span>{badge && <span aria-hidden="true" className="ib-admin-side__count">{badge}</span>}
                        </button>} />}
                    <AccountMenu event={event} approved={!!participant} pinned theme side />
                </>}
                foldable={desktop}
                storageKey={STORAGE_TOWER_COLLAPSED}
                labels={{fold: t("tower.collapse"), unfold: t("tower.expand"), close: t("nav.closeMenu"), pin: t("ui.sideMenu.pin"), unpin: t("ui.sideMenu.unpin")}}
                onNavigate={close}
            />
            <div className="ib-admin-shell__main">
                {!desktop && <header className="ib-topbar">
                    <button ref={menuRef} className="ib-topbar__icon-btn ib-topbar__menu" type="button" aria-label={open ? t("nav.closeMenu") : t("nav.openMenu")} aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}</button>
                    <p className="ib-topbar__title">{items.find(entry => entry.current)?.label ?? event.Name}</p>
                    <div className="ib-topbar__actions"><Clock event={event} until={breakUntil} part={part} counted={path === "/challenges" || path.startsWith("/challenges/")} className="event-side-head__clock" /></div>
                </header>}
                <main ref={mainRef} id="main" tabIndex={-1} className="ib-admin-shell__scroll event-guest-main"><InsideContext.Provider value="site">{children}</InsideContext.Provider></main>
            </div>
        </div>
        <button className="ib-admin-shell__backdrop" type="button" tabIndex={-1} aria-label={t("nav.closeMenu")} onClick={close} />
    </div>;
}
