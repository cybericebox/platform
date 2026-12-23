"use client";

import {useLayoutEffect, useMemo, useRef, useState, type MouseEvent} from "react";
import Link from "next/link";
import {usePathname, useRouter} from "next/navigation";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {Bell, ChevronDown, Menu, MessageSquare, UserRound, X} from "lucide-react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {getNavigationPages} from "@/api/navigationPages";
import {getManagePages} from "@/api/manage";
import {useManageAccess} from "./useManageAccess";
import {signOut} from "@/api/authAPI";
import {getCatalogAccess, getCurrentUser, profilePictureUrl} from "@/api/clientAuth";
import {Popover, PopoverAnchor, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {EventBrandLogo} from "./EventBrandLogo";
import {ThemeToggle} from "./ThemeToggle";
import {VpnHeaderButton} from "./vpn/EventVpn";
import {ManagerEntry} from "./manage/ManagerEntry";
import {clearManualDrafts, useDraftNavigation} from "./manage/manualDraft";
import {useStaffAccess} from "./useStaffAccess";
import {InboxButton} from "./InboxButton";
import {navigationRight} from "./navigationRight";
import {FeedbackLink} from "@/components/FeedbackLink";
import {beforeChallenges, comparePageOrder} from "./content/pageNavigationOrder";
import {withManageOrigin} from "@/utils/returnOrigin";
import {adminOrigin, eventOrigin, exercisesOrigin, idOrigin} from "@/utils/origins";
import {ACCOUNT_MENU_ICON_PROPS, ACCOUNT_MENU_ICONS, ACCOUNT_MENU_LABELS, accountMenu} from "@/utils/accountMenu";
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

// Unified account menu (utils/accountMenu): the same name/email header, entries, labels and
// icons as in every app; the event's own items follow the platform links.

// tower: the trigger of the participant sidebar (avatar, name and the team name under it) and the menu opens upward.
export function AccountMenu({event, approved, pinned, theme, tower}: Required<Pick<Props, "event" | "approved">> & {pinned: boolean; theme: boolean; tower?: {team: string | null}}) {
    const [open, setOpen] = useState(false);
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
        enabled: !!profile.data && !adminTier && !eventOnly,
        retry: false, refetchOnWindowFocus: false,
    });
    const entries = eventOnly ? [] : accountMenu("event", {
        adminTier, catalog: adminTier || catalog.data === true,
        returnTo: typeof window !== "undefined" ? window.location.href : `${eventOrigin(event.Tag)}/`,
    }, {id: idOrigin, admin: adminOrigin, exercises: exercisesOrigin});
    // From /manage the admin link carries the page and the event name, so admin can offer the way back.
    const pathname = usePathname() ?? "";
    const inManage = /^\/manage(\/|$)/.test(pathname);
    if (inManage && typeof window !== "undefined") {
        entries.forEach((entry, index) => {
            if (entry.kind === "link" && entry.key === "admin") entries[index] = {...entry, href: withManageOrigin(entry.href, window.location.href, event.Name)};
        });
    }
    const profileEntry = entries.find(entry => entry.kind === "link" && entry.key === "profile");
    const organizerEntries = inManage ? entries.filter(entry => entry.kind === "link" && entry.key !== "profile") : [];
    const picture = profilePictureUrl(profile.data?.Picture ?? "");
    const avatarInitials = initials(profile.data?.FirstName, profile.data?.LastName, profile.data?.Email);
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
    const leave = () => navigate(() => void performLeave());
    return <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild><button className={tower ? "ib-tower__who" : "event-account__trigger"} type="button" aria-label={t("account.menu")} aria-expanded={open}><span className={tower ? "ib-tower__avatar" : "event-account__avatar"} aria-hidden="true">{picture ? (
            // The API returns an origin-specific media URL; this app is statically exported.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={picture} alt="" width={32} height={32} referrerPolicy="no-referrer" />
        ) : avatarInitials || <UserRound size={18} />}</span>{tower && <span className="ib-tower__person"><b>{`${profile.data?.FirstName ?? ""} ${profile.data?.LastName ?? ""}`.trim() || profile.data?.Email}</b>{tower.team && <small>{tower.team}</small>}</span>}</button></PopoverTrigger>
        <PopoverContent align={tower ? "start" : "end"} side={tower ? "top" : "bottom"} sideOffset={8} collisionPadding={12} className="event-account__menu">
            {profile.data && <div className="event-account__head">
                <b>{`${profile.data.FirstName} ${profile.data.LastName}`.trim() || profile.data.Email}</b>
                {eventOnly ? profile.data.ProfileUnfinished && <span>{t("account.finishLater")}</span> : <span>{profile.data.Email}</span>}
            </div>}
            {profileEntry?.kind === "link" && <a href={profileEntry.href}><ACCOUNT_MENU_ICONS.profile {...ACCOUNT_MENU_ICON_PROPS} />{t(ACCOUNT_MENU_LABELS.profile)}</a>}
            {theme && <ThemeToggle compact />}
            {!pinned && (approved || !preview.active && staff) && <>
                <hr className="event-account__sep" />
                <Link href="/participation" onClick={() => setOpen(false)}>{t("account.participation")}</Link>
            </>}
            {organizerEntries.length > 0 && <>
                <hr className="event-account__sep" />
                {organizerEntries.map(entry => {
                    if (entry.kind !== "link") return null;
                    const Icon = ACCOUNT_MENU_ICONS[entry.key];
                    return <a key={entry.key} href={entry.href}><Icon {...ACCOUNT_MENU_ICON_PROPS} />{t(ACCOUNT_MENU_LABELS[entry.key])}</a>;
                })}
            </>}
            <hr className="event-account__sep" />
            <a href={COOKIE_POLICY_HREF} data-manual-draft-navigation aria-label={t(ACCOUNT_MENU_LABELS.cookiesAria)} onClick={e => {
                e.preventDefault(); setOpen(false); window.setTimeout(openConsentSettings, 0);
            }}><ACCOUNT_MENU_ICONS.cookies {...ACCOUNT_MENU_ICON_PROPS} />{t(ACCOUNT_MENU_LABELS.cookies)}</a>
            {(inManage || tower) && <FeedbackLink app={t("feedback.appEvent", {name: event.Name})}><MessageSquare {...ACCOUNT_MENU_ICON_PROPS} />{t("feedback.link")}</FeedbackLink>}
            <hr className="event-account__sep" />
            <button type="button" onClick={() => void leave()}><ACCOUNT_MENU_ICONS.signOut {...ACCOUNT_MENU_ICON_PROPS} />{t(ACCOUNT_MENU_LABELS.signOut)}</button>
            {signOutError && <p className="event-account__error" role="alert">{t("account.signOutFailed")}</p>}
        </PopoverContent>
    </Popover>;
}

// Participation is a plain section link, like tasks and results.
function PinnedLink({href, label}: {href: string; label: string}) {
    const path = usePathname();
    return <Link className="ib-btn ib-btn--sm ib-btn--ghost event-pin event-pin--page" href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>;
}

// pinned: the participant's items sit in the bar (VPN, “My participation”) instead of the account menu.
// Theme selection lives in the account menu on every authenticated page.
export function EventHeaderActions({onSignIn, event, authenticated, approved = false, pinned = false, theme = true, inbox = true}: Pick<Props, "event" | "authenticated" | "approved"> & {pinned?: boolean; theme?: boolean; inbox?: boolean; onSignIn?: (event: MouseEvent<HTMLAnchorElement>) => void}) {
    // Managers land on “Requests” in /manage; participants see “All”.
    const manage = /^\/manage(\/|$)/.test(usePathname() ?? "");
    const preview = useParticipantPreview(event.EventID);
    const eventOnly = useEventOnly();
    const items = navigationRight({authenticated, approved: approved || preview.active && !!preview.state?.tasks, pinned});
    return <>
        {authenticated && <>
            {items.map(item => {
                if (item === "vpn") return <VpnHeaderButton key={item} />;
                if (item === "participation") return <PinnedLink key={item} href="/participation" label={t("nav.participation")} />;
                if (item === "inbox") return inbox ? <InboxButton key={item} defaultTab={manage ? "requests" : "all"} event={{id: event.EventID, otherEventsHref: `${process.env.NEXT_PUBLIC_MAIN_SITE_URL}/?inbox`, thisSiteOnly: eventOnly}} /> : null;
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
    const pages = useQuery({
        queryKey: ["event-navigation-pages", event.EventID, approved],
        queryFn: () => getNavigationPages(event.EventID),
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
    const results = resultsHref(event, {staff: !preview.active && !!managementAccess.data, started: eventStarted(event), availability});
    const links = useMemo(() => pending ? [] : withResults([
        ...navigationPages.filter(page => beforeChallenges(page.NavigationOrder)).map(page => ({href: `/${page.Slug}`, label: page.Title})),
        // Managers check tasks on the same board as the hidden moderators team.
        ...(approved || !preview.active && managementAccess.data?.CanManage ? [{href: "/challenges", label: t("nav.challenges")}] : []),
        ...navigationPages.filter(page => page.NavigationOrder < 0 && !beforeChallenges(page.NavigationOrder)).map(page => ({href: `/${page.Slug}`, label: page.Title})),
    ], navigationPages.filter(page => page.NavigationOrder >= 0).map(page => ({href: `/${page.Slug}`, label: page.Title})), results), [pending, approved, navigationPages, managementAccess.data, preview.active, results]);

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
    const participant = approved || !preview.active && !!managementAccess.data;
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
                    <button type="button" className="event-navbar__icon" aria-label={t("inbox.title")} disabled><Bell size={18} aria-hidden="true" /></button>
                    <button type="button" className="event-account__trigger" aria-label={t("account.menu")} disabled><UserRound size={18} aria-hidden="true" /></button>
                </> : <>
                {authenticated && !preview.active && <ManagerEntry eventID={event.EventID} variant="nav" />}
                <EventHeaderActions event={event} authenticated={authenticated} approved={approved} pinned={participant} onSignIn={signIn.onClick} />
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
                                <Link href="/participation" aria-current={path === "/participation" ? "page" : undefined} onClick={() => setOpen(false)}>{t("nav.participation")}</Link>
            </>}
            {showManagement && <ManagerEntry eventID={event.EventID} variant="panel" />}
            {!authenticated && !pending && <a className="event-navbar__panel-signin" href={identityHref("/sign-in", event)} onClick={signIn.onClick}>{t("account.signIn")}</a>}
        </nav></PopoverContent>}
        {signIn.accountHref && <SignInWindow open onClose={signIn.close} accountHref={signIn.accountHref} />}
    </Popover>;
}
