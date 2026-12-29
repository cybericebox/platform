"use client";

import { useT } from "@/i18n/useT"
import {useContext, useLayoutEffect, useMemo, useRef, useState, type MouseEvent} from "react";
import Link from "next/link";
import {GuestPages} from "@/utils/guestPages";
import {usePathname, useRouter} from "next/navigation";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {Bell, ChevronDown, ChevronsUpDown, Menu, UserRound, X} from "lucide-react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {getNavigationPages} from "@/api/navigationPages";
import {getManagePages} from "@/api/manage";
import {useManageAccess} from "./useManageAccess";
import {signOut} from "@/api/authAPI";
import {getCatalogAccess, getCurrentUser, profilePictureUrl} from "@/api/clientAuth";
import {Popover, PopoverAnchor, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {EventBrandLogo} from "./EventBrandLogo";
import {VpnHeaderButton} from "./vpn/EventVpn";
import {ManagerEntry} from "./manage/ManagerEntry";
import {NavJoin} from "./NavJoin";
import {clearManualDrafts, useDraftNavigation} from "./manage/manualDraft";
import {useStaffAccess} from "./useStaffAccess";
import {useAccountKey} from "./useAccountKey";
import {InboxButton} from "@ui/user-menus/InboxButton";
import {AccountMenu as HeaderAccountMenu} from "@ui/user-menus/AccountMenu";
import {accountLinks} from "@/components/user-menus/accountLinks";
import "@ui/user-menus/user-menus.css";
import {navigationRight} from "./navigationRight";
import {FeedbackLink} from "@/components/FeedbackLink";
import {beforeChallenges, comparePageOrder} from "./content/pageNavigationOrder";
import {withManageOrigin} from "@/utils/returnOrigin";
import {adminOrigin, eventOrigin, exercisesOrigin, idOrigin} from "@/utils/origins";
import {openConsentSettings} from "@/utils/consent";
import {COOKIE_POLICY_HREF} from "@/components/consent/CookieSettingsLink";
import {t} from "@/i18n/t";
import {useParticipantPreview} from "./ParticipantPreview";
import {initials} from "@/utils/initials";
import {resultsHref} from "./results/resultsEntry";
import {useViewerAvailability} from "./results/useViewerAvailability";
import {eventStarted} from "./useLiveSchedule";
import {SignInWindow} from "./signin/SignInWindow";
import {useCodeSignIn} from "./signin/useCodeSignIn";
import {useEventOnly} from "./signin/useEventOnly";

type Props = {
    event: PublicEventInfo;
    authenticated: boolean;
    approved?: boolean;
    // Account and participation are still loading: show a neutral bar
    // instead of guest navigation that would flash for signed-in users.
    pending?: boolean;
};

function identityHref(path: string, event: PublicEventInfo) {
    const back = eventOrigin(event.Tag);
    if (!idOrigin || !back) return "/";
    return `${idOrigin}${path}?return_to=${encodeURIComponent(`${back}/`)}`;
}

// The shared account menu (components/user-menus): what this site shows in it. The event's own item follows the platform links.

// tower: the trigger of the participant sidebar (avatar, name and the team name under it) and the menu opens upward.
// side: the trigger at the bottom of the organiser side menu, the same as in admin; the menu opens upward.
export function AccountMenu({event, approved, pinned, theme, tower, side = false}: Required<Pick<Props, "event" | "approved">> & {pinned: boolean; theme: boolean; tower?: {team: string | null}; side?: boolean}) {
    const t = useT()
    const [signOutError, setSignOutError] = useState(false);
    const router = useRouter();
    const navigate = useDraftNavigation();
    const queryClient = useQueryClient();
    const profile = useQuery({
        queryKey: ["event-current-user"], queryFn: getCurrentUser,
        retry: false, refetchOnWindowFocus: false,
    });
    const adminTier = !!profile.data && profile.data.Role !== "user";
    // Signed in with a code: the session works on this site only, so the menu leads nowhere else.
    const eventOnly = !!profile.data?.EventOnly;
    // Organizers open the participant pages too, to try them out.
    const {staff} = useStaffAccess(event.EventID);
    const preview = useParticipantPreview(event.EventID);
    const catalog = useQuery({
        queryKey: ["event-catalog-access"], queryFn: getCatalogAccess,
        enabled: !!profile.data && !eventOnly,
        retry: false, refetchOnWindowFocus: false,
    });
    const all = eventOnly ? [] : accountLinks("event", {
        adminTier, catalog: catalog.data === true,
        returnTo: typeof window !== "undefined" ? window.location.href : `${eventOrigin(event.Tag)}/`,
    }, {id: idOrigin, admin: adminOrigin, exercises: exercisesOrigin});
    // In /manage the admin link carries the page and the event name, so admin can offer the way back.
    const inManage = /^\/manage(\/|$)/.test(usePathname() ?? "");
    const links = all.map(link => inManage && link.key === "admin" && typeof window !== "undefined"
        ? {...link, href: withManageOrigin(link.href, window.location.href, event.Name)} : link);
    // On a screen or a stream the one showing is nobody: the demonstration names its own person, the menu stays theirs.
    const demo = preview.active;
    const fullName = demo ? t("participantPreview.member", {number: 1}) : profile.data ? `${profile.data.FirstName} ${profile.data.LastName}`.trim() || profile.data.Email : "";
    const picture = demo ? "" : profilePictureUrl(profile.data?.Picture ?? "");
    // an account not read (yet) shows the neutral person of the loading bar, never a «?»
    const avatar = demo ? t("participantPreview.initials") : profile.data ? initials(profile.data.FirstName, profile.data.LastName, profile.data.Email) : <UserRound size={18} />;
    const performLeave = async () => {
        try {
            setSignOutError(false);
            await signOut();
            clearManualDrafts();
            queryClient.clear();
            router.push("/");
            router.refresh();
        } catch {
            setSignOutError(true);
        }
    };
    const participation = !pinned && (approved || !preview.active && staff)
        ? [{key: "participation", label: t("account.participation"), element: <Link href="/profile" />}] : [];
    return <HeaderAccountMenu
        name={fullName}
        detail={demo ? undefined : eventOnly ? profile.data?.ProfileUnfinished ? t("account.finishLater") : undefined : profile.data?.Email}
        picture={picture || undefined}
        initials={avatar}
        links={links}
        extra={[participation]}
        theme={theme}
        feedback={<FeedbackLink app={t("feedback.appEvent", {name: event.Name})} />}
        cookiesHref={COOKIE_POLICY_HREF}
        onCookies={openConsentSettings}
        onSignOut={() => navigate(() => void performLeave())}
        error={signOutError ? t("account.signOutFailed") : undefined}
        side={tower || side ? "top" : "bottom"}
        align={tower || side ? "start" : "end"}
        trigger={side ? <button className="ib-admin-side__user" type="button" aria-label={t("accountMenu.label")}>
            <span className="ib-admin-side__avatar" aria-hidden="true">{picture
                // eslint-disable-next-line @next/next/no-img-element -- the API returns an origin-specific media URL; this app is statically exported
                ? <img src={picture} alt="" referrerPolicy="no-referrer" />
                : avatar}</span>
            <span className="ib-admin-side__person"><b data-overflow-tip={fullName}>{fullName}</b></span>
            <ChevronsUpDown className="event-manage-side__switch" aria-hidden="true" />
        </button> : tower ? <button className="ib-tower__who" type="button" aria-label={t("accountMenu.label")}>
            <span className="ib-tower__avatar" aria-hidden="true">{picture
                // eslint-disable-next-line @next/next/no-img-element -- the API returns an origin-specific media URL; this app is statically exported
                ? <img src={picture} alt="" width={32} height={32} referrerPolicy="no-referrer" />
                : avatar}</span>
            <span className="ib-tower__person"><b>{fullName}</b>{tower.team && <small>{tower.team}</small>}</span>
        </button> : undefined}
    />;
}

// Participation is a plain section link, like tasks and results.
function PinnedLink({href, label}: {href: string; label: string}) {
    const path = usePathname();
    return <Link className="ib-btn ib-btn--sm ib-btn--ghost event-pin event-pin--page" href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>;
}

// pinned: the participant's items sit in the bar (VPN, “My participation”) instead of the account menu.
// Theme selection lives in the account menu on every authenticated page.
export function EventHeaderActions({onSignIn, event, authenticated, approved = false, pinned = false, theme = true, inbox = true}: Pick<Props, "event" | "authenticated" | "approved"> & {pinned?: boolean; theme?: boolean; inbox?: boolean; onSignIn?: (event: MouseEvent<HTMLAnchorElement>) => void}) {
    const t = useT()
    const preview = useParticipantPreview(event.EventID);
    const eventOnly = useEventOnly();
    // another account starts its bell from nothing
    const account = useAccountKey();
    const items = navigationRight({authenticated, approved: approved || preview.active && !!preview.state?.tasks, pinned});
    return <>
        {authenticated && <>
            {items.map(item => {
                if (item === "vpn") return <VpnHeaderButton key={item} />;
                if (item === "participation") return <PinnedLink key={item} href="/profile" label={t("nav.participation")} />;
                if (item === "inbox") return inbox ? <InboxButton key={`${item}:${account}`} event={{id: event.EventID, otherEventsHref: `${process.env.NEXT_PUBLIC_MAIN_SITE_URL}/?inbox`, thisSiteOnly: eventOnly}} /> : null;
                return <AccountMenu key={item} event={event} approved={approved} pinned={pinned} theme={theme} />;
            })}
        </>}
        {!authenticated && <a className="ib-btn ib-btn--sm ib-btn--ghost ib-navbar__signin" href={identityHref("/sign-in", event)} onClick={onSignIn}>{t("account.signIn")}</a>}
    </>;
}

// «Results» sits between the pages placed before it and the rest. An own results page already in the menu keeps its
// own title and place.
function withResults(before: {href: string; label: string}[], after: {href: string; label: string}[], results: string | null) {
    const listed = results === null || [...before, ...after].some(link => link.href === results);
    return [...before, ...(listed ? [] : [{href: results, label: t("nav.results")}]), ...after];
}

export function EventNavbar({event, authenticated, approved = false, pending = false}: Props) {
    const t = useT()
    const path = usePathname();
    const preview = useParticipantPreview(event.EventID);
    const [open, setOpen] = useState(false);
    const [moreOpen, setMoreOpen] = useState(false);
    const [visibleCount, setVisibleCount] = useState(Number.POSITIVE_INFINITY);
    const navRef = useRef<HTMLElement>(null);
    const measureRef = useRef<HTMLUListElement>(null);
    const measureMoreRef = useRef<HTMLButtonElement>(null);
    const headerRef = useRef<HTMLElement>(null);
    const toggleRef = useRef<HTMLButtonElement>(null);
    const guestPages = useContext(GuestPages);
    const pages = useQuery({
        queryKey: ["event-navigation-pages", event.EventID, approved],
        queryFn: () => getNavigationPages(event.EventID),
        // Who reads is known first: asked as a guest and again as a participant, the list was read twice.
        enabled: !pending,
        initialData: approved ? undefined : guestPages,
        retry: false, refetchOnWindowFocus: false,
    });
    const managementAccess = useManageAccess(event.EventID, authenticated);
    const signIn = useCodeSignIn(!authenticated && !pending);
    const managedPages = useQuery({
        queryKey: ["event-management-pages", event.EventID],
        queryFn: () => getManagePages(event.EventID),
        enabled: !!managementAccess.data,
        retry: false, refetchOnWindowFocus: false,
    });
    const navigationPages = useMemo(() => managedPages.data
        ? [...managedPages.data].filter(page => page.PublishedAt && page.Navigation !== 0 && (!preview.active || page.Visibility === 0 || approved && page.Visibility === 1)).sort(comparePageOrder)
        : preview.active ? [] : pages.data ?? [], [managedPages.data, pages.data, preview.active, approved]);
    const {availability} = useViewerAvailability(event.EventID, event);
    const results = resultsHref(event, {staff: !preview.active && !!managementAccess.data, started: preview.active || eventStarted(event), availability});
    const links = useMemo(() => pending ? [] : withResults([
        ...navigationPages.filter(page => beforeChallenges(page.NavigationOrder)).map(page => ({href: `/${page.Slug}`, label: page.Title})),
        // Managers check tasks on the same board as the hidden moderators team.
        // A participant has one button to the tasks instead of a section link.
        ...(preview.active ? approved ? [{href: "/challenges", label: t("nav.challenges")}] : [] : !approved && managementAccess.data?.CanManage ? [{href: "/challenges", label: t("nav.challenges")}] : []),
        ...navigationPages.filter(page => page.NavigationOrder < 0 && !beforeChallenges(page.NavigationOrder)).map(page => ({href: `/${page.Slug}`, label: page.Title})),
    ], navigationPages.filter(page => page.NavigationOrder >= 0).map(page => ({href: `/${page.Slug}`, label: page.Title})), results), [t, pending, approved, navigationPages, managementAccess.data, preview.active, results]);

    useLayoutEffect(() => {
        const nav = navRef.current;
        const measureList = measureRef.current;
        const measureMore = measureMoreRef.current;
        if (!nav || !measureList || !measureMore) return;
        const measure = () => {
            if (!nav.clientWidth) return;
            const widths = Array.from(measureList.children, item => (item as HTMLElement).offsetWidth);
            const total = widths.reduce((sum, width) => sum + width, 0) + Math.max(0, widths.length - 1) * 2;
            if (total <= nav.clientWidth) {
                setVisibleCount(widths.length);
                setMoreOpen(false);
                return;
            }
            const room = Math.max(0, nav.clientWidth - measureMore.offsetWidth - 2);
            let used = 0;
            let count = 0;
            for (const width of widths) {
                if (used + width > room) break;
                used += width + 2;
                count++;
            }
            setVisibleCount(count);
        };
        const frame = requestAnimationFrame(measure);
        const observer = new ResizeObserver(measure);
        observer.observe(nav);
        void document.fonts?.ready.then(measure);
        return () => { cancelAnimationFrame(frame); observer.disconnect(); };
    }, [links]);

    // The participant's own pages sit on the right; organizers see them to try them out.
    const enter = authenticated && approved && !preview.active;
    const participant = approved && preview.active || !preview.active && !approved && !!managementAccess.data;
    const overflow = links.slice(visibleCount);
    const showParticipation = authenticated && participant;
    const showManagement = authenticated && !preview.active && !!managementAccess.data;
    const navigationPending = pending || pages.isPending || (authenticated && managementAccess.pending) || (!!managementAccess.data && managedPages.isPending);
    const hasMobileMenu = !navigationPending && (links.length > 0 || showParticipation || showManagement);
    const menuExpanded = hasMobileMenu && open;
    useLayoutEffect(() => {
        const header = headerRef.current;
        if (!header) return;
        const closeOnDesktop = () => {if (header.clientWidth > 760) setOpen(false);};
        const observer = new ResizeObserver(closeOnDesktop);
        observer.observe(header);
        return () => observer.disconnect();
    }, []);
    return <Popover modal open={menuExpanded} onOpenChange={setOpen}>
        <PopoverAnchor asChild><header ref={headerRef} className={`ib-navbar event-navbar${hasMobileMenu || navigationPending ? "" : " event-navbar--no-menu"}${menuExpanded ? " is-open" : ""}`} aria-busy={navigationPending || undefined}>
        <div className="ib-navbar__bar">
            <Link className="ib-navbar__brand" href="/" aria-label={t("nav.brand", {name: event.Name})} onClick={() => setOpen(false)}>
                <EventBrandLogo event={event} className="ib-navbar__crest" />
                <span className="ib-navbar__name">{event.Name}</span>
            </Link>
            <nav className="ib-navbar__nav" aria-label={t("nav.sections")} ref={navRef}>
                <ul className="ib-navbar__tabs">{links.slice(0, visibleCount).map(link => <li key={link.href}><Link className="ib-navbar__link" href={link.href} aria-current={path === link.href ? "page" : undefined}>{link.label}</Link></li>)}</ul>
                {overflow.length > 0 && <div className="ib-navbar__more"><Popover open={moreOpen} onOpenChange={setMoreOpen}><PopoverTrigger asChild><button className={`ib-navbar__more-btn${overflow.some(link => path === link.href) ? " is-current" : ""}`} type="button">{t("nav.more")} <ChevronDown className="ib-icon" /></button></PopoverTrigger><PopoverContent align="start" sideOffset={4} className="event-navbar__more-menu">{overflow.map(link => <Link key={link.href} href={link.href} aria-current={path === link.href ? "page" : undefined} onClick={() => setMoreOpen(false)}>{link.label}</Link>)}</PopoverContent></Popover></div>}
                <ul className="ib-navbar__tabs event-navbar__measure" ref={measureRef} aria-hidden="true">{links.map(link => <li key={link.href}><span className="ib-navbar__link">{link.label}</span></li>)}</ul>
                <button className="ib-navbar__more-btn event-navbar__more-measure" type="button" ref={measureMoreRef} tabIndex={-1} aria-hidden="true">{t("nav.more")} <ChevronDown className="ib-icon" /></button>
            </nav>
            <div className="ib-navbar__actions">
                {pending ? <>
                    <button type="button" className="ib-head ib-head-btn ib-head-bell" aria-label={t("inbox.title")} disabled><Bell size={18} strokeWidth={2} aria-hidden="true" /></button>
                    <button type="button" className="ib-head ib-head-btn ib-head-avatar" aria-label={t("accountMenu.label")} disabled><span><UserRound size={18} aria-hidden="true" /></span></button>
                </> : <>
                {authenticated && !preview.active && <ManagerEntry eventID={event.EventID} variant="nav" />}
                {enter && <Link className="ib-btn ib-btn--sm ib-btn--primary event-navbar__enter" href="/challenges">{t("nav.toChallenges")}</Link>}
                {!approved && path !== "/join" && <NavJoin event={event} />}
                {/* The organiser's own inbox names real people: the demonstration has none. */}
                <EventHeaderActions event={event} authenticated={authenticated} approved={approved} pinned={participant} inbox={!preview.active} onSignIn={signIn.onClick} />
                </>}
                {(hasMobileMenu || navigationPending) && <PopoverTrigger asChild><button ref={toggleRef} className="ib-navbar__toggle" type="button" disabled={navigationPending} aria-expanded={menuExpanded} aria-controls="event-menu" aria-label={menuExpanded ? t("nav.closeMenu") : t("nav.openMenu")}>{menuExpanded ? <X size={20} /> : <Menu size={20} />}</button></PopoverTrigger>}
            </div>
        </div>
        </header></PopoverAnchor>
        {hasMobileMenu && <PopoverContent id="event-menu" className="event-mobile-menu" aria-label={t("nav.mobile")} side="bottom" align="start" sideOffset={0} avoidCollisions={false}
            // Focus goes back to the menu button without scrolling: the sticky button's own place is the page top, and
            // the default focus() scrolled a page read halfway down back to the top when the menu closed.
            onCloseAutoFocus={event => {event.preventDefault(); toggleRef.current?.focus({preventScroll: true});}}
            // After the link's own handler, never in the capture phase: closing there removes the link before it can
            // open its page in place, and the browser then loads the whole document.
            onClick={event => {if (event.target instanceof Element && event.target.closest("a")) setOpen(false);}}>
        <nav className="event-mobile-menu__links" aria-label={t("nav.mobile")}>
            {links.map(link => <Link key={link.href} href={link.href} aria-current={path === link.href ? "page" : undefined} onClick={() => setOpen(false)}>{link.label}</Link>)}
            {showParticipation && <>
                                <Link href="/profile" aria-current={path === "/profile" ? "page" : undefined} onClick={() => setOpen(false)}>{t("nav.participation")}</Link>
            </>}
            {showManagement && <ManagerEntry eventID={event.EventID} variant="panel" />}
            {!authenticated && !pending && <a className="event-navbar__panel-signin" href={identityHref("/sign-in", event)} onClick={signIn.onClick}>{t("account.signIn")}</a>}
        </nav></PopoverContent>}
        {signIn.accountHref && <SignInWindow open onClose={signIn.close} accountHref={signIn.accountHref} />}
    </Popover>;
}
