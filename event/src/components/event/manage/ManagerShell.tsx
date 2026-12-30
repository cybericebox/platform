"use client";

import {InsideContext} from "@/components/event/insideFrame";
import {safetyPollMs} from "@/utils/participantSignals";
import { useT } from "@/i18n/useT"
import {useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode} from "react";
import {isRouteWaiting, subscribeRouteWait} from "@/utils/routeWait";
import {isJuryView, JURY_HOME, ManagerContext} from "./managerContext";
import {EventErrorScreen} from "@/components/event/EventErrorScreen";
import {usePathname, useRouter} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {getCurrentUser} from "@/api/clientAuth";
import {useManageAccess} from "../useManageAccess";
import {getManageAccess, getManageLifecycle, getManagePages, ManageApiError} from "@/api/manage";
import {SiteBannerBar} from "../SiteBanners";
import {EventLoading} from "../EventLoading";
import {EventHeaderActions} from "../EventNavigation";
import {OutageShell} from "../OutageShell";
import {NoAccessScreen} from "../NoAccessScreen";
import {SignInRedirect} from "../SignInRedirect";
import {useAnalyticsAccess} from "./analytics/useAnalyticsAccess";
import {EventState, ManagerTopBar} from "./ManagerTopBar";
import {SetupCount} from "./setup/SetupChip";
import {menuPlace} from "./managerMenu";
import {ManagerSideAccount} from "./ManagerSideAccount";
import {useMediaQuery} from "@/utils/useMediaQuery";
import {ManagerSidebar} from "./ManagerSidebar";
import {useWaitingReports} from "./review/useWaitingReports";
import {useDrawerContract} from "./useDrawerContract";
import {managerCrumbs} from "./managerNavigation";
import {SECOND_FACTOR_ENROLMENT_REQUIRED} from "@/utils/signInRedirect";
import {SkipLink} from "@/components/ui/SkipLink";

import {ViewEventEntry} from "../ViewAsEntry";
import {useRunStream} from "./useRunStream";
import {ManualDraftProvider} from "./manualDraft";
import {ModulesBar} from "./ModulesBar";
import {PageLine, PageTitleContext} from "./PageLine";
import {CompactMenuContext} from "./compactMenu";
import {useScrollMemory} from "../useScrollMemory";


export function useManager() {
    const context = useContext(ManagerContext);
    if (!context) throw new Error("Manager context is unavailable");
    return context;
}


// fallback: shown instead of the loader, redirect and screens of the access check (the global error screen uses it).
export function ManagerShell({event, children, onSection, fallback}: {event: PublicEventInfo; children: ReactNode; onSection?: (title: string | null) => void; fallback?: ReactNode}) {
    const t = useT()
    const pathname = usePathname();
    const router = useRouter();
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [compact, setCompact] = useState(false);
    const sidebarRef = useRef<HTMLElement>(null);
    const menuRef = useRef<HTMLButtonElement>(null);
    const scrollRef = useRef<HTMLElement>(null);
    useScrollMemory(scrollRef);
    // The next page of the panel is on the way (told after a moment only, so a quick one comes with no sign at all).
    const pageWaiting = useSyncExternalStore(subscribeRouteWait, isRouteWaiting, () => false);
    // A wide screen has no top bar: all of it stands in the side menu. A phone keeps the bar.
    const desktop = useMediaQuery("(min-width: 768px)", false);
    const titleRef = useRef<HTMLParagraphElement>(null);
    const [ownTitle, setOwnTitle] = useState<string | null>(null);
    const actionsRef = useRef<HTMLDivElement>(null);
    const closeDrawer = useCallback(() => setDrawerOpen(false), []);
    // The phone menu opens under the top bar (AGENTS.md «Mobile menu»): the bar stays in place and its menu button
    // turns into «close»; everything else behind the menu is inert, and a tap outside the menu closes it.
    useDrawerContract({open: drawerOpen, onClose: closeDrawer, drawer: sidebarRef, opener: menuRef, behind: [scrollRef, titleRef, actionsRef]});
    useEffect(() => {
        if (!drawerOpen) return;
        const outside = (event: PointerEvent) => {
            if (event.target instanceof Node && (sidebarRef.current?.contains(event.target) || menuRef.current?.contains(event.target))) return;
            // A menu opened from the drawer is drawn outside it: a tap in it is a tap in the drawer.
            if (event.target instanceof Element && event.target.closest("[data-radix-popper-content-wrapper]")) return;
            closeDrawer();
        };
        // Widened to the desktop layout (sidebar in place): the menu closes, so nothing stays inert behind it.
        const desktop = window.matchMedia?.("(min-width: 768px)");
        const onWide = () => {if (desktop?.matches) closeDrawer();};
        document.addEventListener("pointerdown", outside, true);
        desktop?.addEventListener?.("change", onWide);
        return () => {
            document.removeEventListener("pointerdown", outside, true);
            desktop?.removeEventListener?.("change", onWide);
        };
    }, [drawerOpen, closeDrawer]);
    // The manage API is not asked for a guest or for a participant who is no staff: the answer is known and it is «no».
    const viewer = useManageAccess(event.EventID);
    const access = useQuery({
        queryKey: ["event-management-access", event.EventID],
        queryFn: () => getManageAccess(event.EventID),
        enabled: viewer.mayManage,
        retry: false,
        refetchInterval: false,
        refetchOnWindowFocus: false,
    });
    const pages = useQuery({
        queryKey: ["event-management-pages", event.EventID],
        queryFn: () => getManagePages(event.EventID),
        enabled: !!access.data && !isJuryView(access.data.Keys),
        retry: false, refetchOnWindowFocus: false,
    });

    // Platform staff always get the way back to the platform panel; others only through a validated `?from=`.
    const profile = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false});
    const platformStaff = !!profile.data && profile.data.Role !== "user";

    // A juror who is no organiser sees the page of fair play only: nothing else of the panel is asked for.
    const jury = !!access.data && isJuryView(access.data.Keys);
    const analytics = useAnalyticsAccess(event.EventID, !!access.data && !jury);
    // Appeals and reports without an answer are the jury's own work, so a juror gets the number too.
    const reportCount = useWaitingReports(event.EventID, {enabled: !!access.data, keys: access.data?.Keys}).total;
    // The preparation stays in the menu through the whole event: while it runs and after it, it shows what is set.
    const runLive = useRunStream(event.EventID, !!access.data);
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", event.EventID], queryFn: () => getManageLifecycle(event.EventID), enabled: !!access.data && !jury, retry: false, refetchOnWindowFocus: false, refetchInterval: runLive ? safetyPollMs : 60000});
    const preparing = !!lifecycle.data;
    const juryPlace = pathname === JURY_HOME || pathname.startsWith(`${JURY_HOME}/`);
    const juryEntry = jury && (pathname === "/manage" || pathname === "/manage/");
    useEffect(() => {
        if (juryEntry) router.replace(JURY_HOME);
    }, [juryEntry, router]);
    const crumbs = access.data ? managerCrumbs(pathname, pages.data ?? [], event.Participation === 1) : null;
    const place = menuPlace(pathname);
    const section = place?.tab.href === pathname ? place.tab.label() : crumbs ? crumbs[crumbs.length - 1].label : null;
    // The top bar of a phone names the item of the menu the page stands under.
    const title = place ? ((event.Participation !== 1 && place.item.soloLabel) || place.item.label)() : crumbs ? (crumbs.findLast(crumb => crumb.href) ?? crumbs[crumbs.length - 1]).label : t("manage.nav.eventManagement");
    useEffect(() => {
        onSection?.(section);
        return () => onSection?.(null);
    }, [section, onSection]);

    if (fallback && (!access.data || !profile.data)) return fallback;
    if (viewer.signedOut) return <SignInRedirect event={event} />;
    if (viewer.denied) return <NoAccessScreen event={event} title={t("manage.shell.forbiddenTitle")} homeHref="/" />;
    // The menu comes whole: the state of the event and the analytics right are part of it.
    if (access.isPending || profile.isPending || !!access.data && (analytics.isLoading || lifecycle.isLoading)) return <EventLoading event={event} full label={t("manage.shell.checkingAccess")} />;
    if (access.isError) {
        const status = access.error instanceof ManageApiError ? access.error.status : 0;
        // In an outage the modal covers this error; where only this read fails there is no modal, and the error is what shows.
        // 401: no session, straight to the sign-in and back here (no screen in between). 403: signed in without rights.
        if (status === 401) return <SignInRedirect event={event} />;
        // 403 held at enrolment: the call already sent the browser to the ID second-factor page.
        if (status === 403 && access.error instanceof ManageApiError && access.error.code === SECOND_FACTOR_ENROLMENT_REQUIRED) return <EventLoading event={event} full label={t("auth.secondFactorRedirect")} />;
        if (status === 403) return <NoAccessScreen event={event} title={t("manage.shell.forbiddenTitle")} homeHref="/" />;
        return <OutageShell manage event={event}><EventErrorScreen title={t("manage.shell.loadFailedTitle")} body={t("manage.shell.loadFailedBody")} error={access.error} onRetry={() => void access.refetch()} page /></OutageShell>;
    }

    if (profile.isError && !profile.data) return <OutageShell manage event={event}><EventErrorScreen title={t("manage.shell.loadFailedTitle")} body={t("manage.shell.loadFailedBody")} error={profile.error} onRetry={() => void profile.refetch()} page /></OutageShell>;

    return <ManualDraftProvider userID={profile.data?.ID ?? ""} eventID={event.EventID}><div className="event-manage-frame">
        <SiteBannerBar eventID={event.EventID} />
        <div className={`ib-admin-shell event-manage-shell${drawerOpen ? " is-drawer-open" : ""}`}>
        <SkipLink />
        <div className="ib-admin-shell__layout">
            <ManagerSidebar asideRef={sidebarRef} drawerOpen={drawerOpen} desktop={desktop} compact={compact} account={<ManagerSideAccount event={event} inbox={!jury} />} event={event} pathname={pathname} pages={pages.data} pagesError={pages.isError} canManage={access.data.CanManage} keys={access.data.Keys} platformStaff={platformStaff} infrastructureAllowed={access.data.InfrastructureAllowed} analytics={analytics.data} reportCount={reportCount} preparation={{shown: preparing, badge: ["not_published", "published", "started"].includes(lifecycle.data?.Status ?? "") && <SetupCount eventID={event.EventID} />}}
                status={!jury && <EventState eventID={event.EventID} short />} preview={!jury && <ViewEventEntry eventID={event.EventID} registration={event.Registration} keys={access.data.Keys} canManage={access.data.CanManage} />} onRetryPages={() => void pages.refetch()} onNavigate={closeDrawer} />
            <div className="ib-admin-shell__main">
                {!desktop && <ManagerTopBar title={ownTitle ?? title} drawerOpen={drawerOpen} onMenu={() => setDrawerOpen(open => !open)} menuRef={menuRef} titleRef={titleRef} actionsRef={actionsRef}
                    account={<EventHeaderActions event={event} authenticated inbox={!jury} />} />}
                <main ref={scrollRef} id="main" tabIndex={-1} className="ib-admin-shell__scroll"><InsideContext.Provider value="panel"><ManagerContext.Provider value={{event, canManage: access.data.CanManage, canExport: access.data.CanExport, keys: access.data.Keys, inactive: access.data.Inactive, runLive}}>{jury && !juryPlace ? (juryEntry ? <EventLoading event={event} label={t("manage.shell.checkingAccess")} /> : <NoAccessScreen framed title={t("manage.shell.juryForbiddenTitle")} homeHref={JURY_HOME} homeLabel={t("manage.shell.juryHome")} noSwitch />) : <>{!jury && <ModulesBar eventID={event.EventID} />}<CompactMenuContext.Provider value={setCompact}><PageTitleContext.Provider value={setOwnTitle}><PageLine pathname={pathname} gone={ownTitle === ""} title={ownTitle !== "" && (place || crumbs) ? title : undefined} viewer={{jury, canManage: access.data.CanManage, keys: access.data.Keys, infrastructure: access.data.InfrastructureAllowed, sensitive: !!analytics.data?.Sensitive, analytics: !!analytics.data?.Sections, teams: event.Participation === 1}} solo={event.Participation !== 1}>{children}</PageLine></PageTitleContext.Provider></CompactMenuContext.Provider></>}</ManagerContext.Provider></InsideContext.Provider></main>
                {pageWaiting && <div className="event-manage-wait"><EventLoading event={event} /></div>}
            </div>
        </div>
        <button className="ib-admin-shell__backdrop" type="button" aria-label={t("manage.shell.closeMenu")} onClick={closeDrawer} />
        </div>
    </div></ManualDraftProvider>;
}
