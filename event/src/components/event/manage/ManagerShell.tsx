"use client";

import { useT } from "@/i18n/useT"
import {useCallback, useContext, useEffect, useRef, useState, type ReactNode} from "react";
import {isJuryView, JURY_HOME, ManagerContext} from "./managerContext";
import {EventErrorScreen} from "@/components/event/EventErrorScreen";
import Link from "next/link";
import {usePathname, useRouter} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {Menu, X} from "lucide-react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {getCurrentUser} from "@/api/clientAuth";
import {getManageAccess, getManagePages, ManageApiError} from "@/api/manage";
import {SiteBannerBar} from "../SiteBanners";
import {EventLoading} from "../EventLoading";
import {EventHeaderActions} from "../EventNavigation";
import {OutageShell} from "../OutageShell";
import {NoAccessScreen} from "../NoAccessScreen";
import {SignInRedirect} from "../SignInRedirect";
import {useAnalyticsAccess} from "./analytics/useAnalyticsAccess";
import {SetupCount} from "./setup/SetupChip";
import {ManagerSideAccount} from "./ManagerSideAccount";
import {useMediaQuery} from "@/utils/useMediaQuery";
import {ManagerSidebar} from "./ManagerSidebar";
import {useWaitingReports} from "./review/useWaitingReports";
import {useDrawerContract} from "./useDrawerContract";
import {managerCrumbs} from "./managerNavigation";
import {loadFailure} from "@/utils/loadFailure";
import {SECOND_FACTOR_ENROLMENT_REQUIRED} from "@/utils/signInRedirect";
import {SkipLink} from "@/components/ui/SkipLink";

import {ParticipantPreviewEntry} from "../ParticipantPreview";
import {ManualDraftProvider} from "./manualDraft";
import {ModulesBar} from "./ModulesBar";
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
    const sidebarRef = useRef<HTMLElement>(null);
    const menuRef = useRef<HTMLButtonElement>(null);
    const scrollRef = useRef<HTMLElement>(null);
    useScrollMemory(scrollRef);
    // Wide screens have no top bar: the bell and the account stand in the side menu.
    const desktop = useMediaQuery("(min-width: 768px)", false);
    const crumbsRef = useRef<HTMLOListElement>(null);
    const actionsRef = useRef<HTMLDivElement>(null);
    const closeDrawer = useCallback(() => setDrawerOpen(false), []);
    // The phone menu opens under the top bar (AGENTS.md «Mobile menu»): the bar stays in place and its menu button
    // turns into «close»; everything else behind the menu is inert, and a tap outside the menu closes it.
    useDrawerContract({open: drawerOpen, onClose: closeDrawer, drawer: sidebarRef, opener: menuRef, behind: [scrollRef, crumbsRef, actionsRef]});
    useEffect(() => {
        if (!drawerOpen) return;
        const outside = (event: PointerEvent) => {
            if (event.target instanceof Node && (sidebarRef.current?.contains(event.target) || menuRef.current?.contains(event.target))) return;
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
    const access = useQuery({
        queryKey: ["event-management-access", event.EventID],
        queryFn: () => getManageAccess(event.EventID),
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
    const reportCount = useWaitingReports(event.EventID, {enabled: !!access.data, keys: access.data?.Keys}).length;
    const juryPlace = pathname === JURY_HOME || pathname.startsWith(`${JURY_HOME}/`);
    const juryEntry = jury && (pathname === "/manage" || pathname === "/manage/");
    useEffect(() => {
        if (juryEntry) router.replace(JURY_HOME);
    }, [juryEntry, router]);
    const crumbs = access.data ? managerCrumbs(pathname, pages.data ?? [], event.Participation === 1) : null;
    const section = crumbs ? crumbs[crumbs.length - 1].label : null;
    useEffect(() => {
        onSection?.(section);
        return () => onSection?.(null);
    }, [section, onSection]);

    if (fallback && (!access.data || !profile.data)) return fallback;
    if (access.isPending || profile.isPending) return <EventLoading event={event} full label={t("manage.shell.checkingAccess")} />;
    if (access.isError) {
        const status = access.error instanceof ManageApiError ? access.error.status : 0;
        // An outage keeps the frame under the outage modal; access refetches on recovery.
        if (loadFailure(access.error) === "unavailable") return <OutageShell manage event={event} />;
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
            <ManagerSidebar asideRef={sidebarRef} drawerOpen={drawerOpen} desktop={desktop} setupCount={!jury && <SetupCount eventID={event.EventID} />} preview={access.data.CanManage && <ParticipantPreviewEntry eventID={event.EventID} registration={event.Registration} />} account={<ManagerSideAccount event={event} inbox={!jury} />} event={event} pathname={pathname} pages={pages.data} pagesError={pages.isError} canManage={access.data.CanManage} keys={access.data.Keys} platformStaff={platformStaff} infrastructureAllowed={access.data.InfrastructureAllowed} analytics={analytics.data} reportCount={reportCount} onRetryPages={() => void pages.refetch()} onNavigate={closeDrawer} />
            <div className="ib-admin-shell__main">
                <header className="ib-topbar">
                    <button ref={menuRef} className="ib-topbar__icon-btn ib-topbar__menu" type="button" aria-label={drawerOpen ? t("manage.shell.closeMenu") : t("manage.shell.openMenu")} aria-expanded={drawerOpen} onClick={() => setDrawerOpen(open => !open)}>{drawerOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}</button>
                    <ol ref={crumbsRef} className="ib-topbar__crumbs">{(crumbs ?? [{label: t("manage.nav.eventManagement")}]).map((crumb, index, all) => index === all.length - 1
                        ? <li key={index} aria-current="page">{crumb.label}</li>
                        : <li key={index}>{crumb.href ? <Link href={crumb.href}>{crumb.label}</Link> : crumb.label}</li>)}</ol>
                    <div ref={actionsRef} className="ib-topbar__actions">{!desktop && <EventHeaderActions event={event} authenticated inbox={!jury} />}</div>
                </header>
                <main ref={scrollRef} id="main" tabIndex={-1} className="ib-admin-shell__scroll"><ManagerContext.Provider value={{event, canManage: access.data.CanManage, canExport: access.data.CanExport, keys: access.data.Keys}}>{jury && !juryPlace ? (juryEntry ? <EventLoading event={event} label={t("manage.shell.checkingAccess")} /> : <NoAccessScreen framed title={t("manage.shell.juryForbiddenTitle")} homeHref={JURY_HOME} homeLabel={t("manage.shell.juryHome")} noSwitch />) : <>{!jury && <ModulesBar eventID={event.EventID} />}{children}</>}</ManagerContext.Provider></main>
            </div>
        </div>
        <button className="ib-admin-shell__backdrop" type="button" aria-label={t("manage.shell.closeMenu")} onClick={closeDrawer} />
        </div>
    </div></ManualDraftProvider>;
}
