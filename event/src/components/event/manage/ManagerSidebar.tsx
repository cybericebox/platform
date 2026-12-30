"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useState, type ReactNode, type RefObject} from "react";
import Link from "next/link";
import {FileText, Plus} from "lucide-react";
import {isJuryView} from "./managerContext";
import {menuPlace, visibleMenu, type MenuItem} from "./managerMenu";
import type {ManagePage} from "@/api/manage";
import type {AnalyticsAccess} from "@/api/manageAnalytics";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {EventBrandLogo} from "../EventBrandLogo";
import {comparePageOrder} from "../content/pageNavigationOrder";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {readAdminReturn} from "@/utils/returnOrigin";
import {adminOrigin} from "@/utils/origins";
import {SideMenu, type SideGroup, type SideItem} from "@ui/side-menu/SideMenu";
import {STORAGE_SIDE_COLLAPSED} from "@/utils/storageKeys";
import "../sideHead.css";

export function ManagerSidebar({asideRef, drawerOpen = false, desktop = false, compact = false, account, event, pathname, pages, pagesError, canManage, keys, platformStaff = false, infrastructureAllowed, analytics, reportCount = 0, preparation, status, preview, onRetryPages, onNavigate}: {
    asideRef?: RefObject<HTMLElement | null>;
    // Narrow screens show the sidebar as a modal drawer.
    drawerOpen?: boolean;
    // A wide screen: the menu folds to icons and carries the account at its bottom.
    desktop?: boolean;
    // The open page asks for the room: the menu is icons while it stays.
    compact?: boolean;
    account?: ReactNode;
    event: PublicEventInfo;
    pathname: string;
    pages?: ManagePage[];
    pagesError: boolean;
    canManage: boolean;
    // The event keys of the caller (GET /manage/access); absent from an older backend.
    keys?: string[];
    // Platform staff see the way back to the platform panel even without a `?from=`.
    platformStaff?: boolean;
    infrastructureAllowed: boolean;
    // What the viewer may see of the analytics; without it the group is hidden.
    analytics?: AnalyticsAccess;
    // Appeals and problem reports without an answer: a number beside «Чесна гра», none when there are none.
    reportCount?: number;
    // Preparation is in the menu until the start, with what is left of it.
    preparation?: {shown: boolean; badge?: ReactNode};
    // In the head of the menu on a wide screen: the state of the event and the entry to the participant's view.
    status?: ReactNode;
    preview?: ReactNode;
    onRetryPages: () => void;
    onNavigate: () => void;
}) {
    const t = useT()
    // The group that holds the current page opens on its own, at mount and on every navigation; the reader can open others.
    const place = menuPlace(pathname);
    const activeGroupID = pathname.startsWith("/manage/content/") ? "pages" : place?.group ?? null;
    // A juror who is no organiser sees the page of fair play only.
    const jury = isJuryView(keys);
    const readOnly = !canManage && !jury;
    const menu = visibleMenu({jury, canManage, keys, infrastructure: infrastructureAllowed, sensitive: !!analytics?.Sensitive, analytics: !!analytics?.Sections, teams: event.Participation === 1});
    const sideItem = (item: MenuItem): SideItem => {
        const tabs = item.tabs;
        const label = item.label();
        return {
            href: tabs[0].href, label, icon: item.icon, overflowTip: label, current: place?.item.id === item.id, dividerBefore: item.id === "templates",
            trail: item.id === "prepare" ? preparation?.badge
                : item.id === "reports" && reportCount > 0 && <span className="ib-admin-side__count"><span aria-hidden="true">{reportCount}</span><span className="ib-sr">{t("manage.fairplay.waiting", {count: reportCount})}</span></span>,
        };
    };
    // Set when the user came from the platform admin (a validated `?from=`, kept for the session).
    const [adminReturn, setAdminReturn] = useState<string | null>(null);
    useEffect(() => {
        let storage: Storage | null = null;
        try {storage = window.sessionStorage;} catch { /* Blocked storage: only the address counts. */ }
        // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only state, unknown on the server
        setAdminReturn(readAdminReturn(window.location.search, storage));
    }, []);

    const platformHref = adminReturn ?? (platformStaff && adminOrigin ? adminOrigin : null);

    const top: SideItem[] = menu.top.filter(item => item.id !== "prepare" || preparation?.shown).map(sideItem);
    const sections: SideGroup[] = menu.groups.map(group => ({
        id: group.id,
        label: group.label(),
        icon: group.icon,
        items: group.items.map(sideItem),
        // The organiser's own pages, after the fixed items of «Pages».
        extra: group.id === "pages" && <>
            {[...(pages ?? [])].sort(comparePageOrder).map(page => {
                const editorSlug = page.Draft?.Slug ?? page.Slug;
                const title = page.Draft?.Title ?? page.Title;
                const state = !page.PublishedAt ? t("manage.nav.page.unpublished") : page.Draft ? t("manage.nav.page.unpublishedChanges") : "";
                return <Link className="ib-admin-side__item" key={page.ID} href={`/manage/content/pages/${editorSlug}`} aria-current={pathname === `/manage/content/pages/${editorSlug}` ? "page" : undefined} onClick={onNavigate}><FileText aria-hidden="true" /><span className="ib-admin-side__label" data-overflow-tip={state ? t("manage.nav.page.titleWithState", {title, state}) : title}>{title}</span>{state && <span className="ib-admin-side__draft">{page.PublishedAt ? t("manage.nav.page.draftBadge") : t("manage.nav.page.unpublishedBadge")}</span>}</Link>;
            })}
            {pagesError && <div className="event-manage-sidebar__error" role="alert">{t("manage.nav.pagesUnavailable")} <button type="button" onClick={onRetryPages}>{t("common.retry")}</button></div>}
            {canManage && <Link className="ib-admin-side__item event-manage-sidebar__add" href="/manage/content/pages/new" aria-current={pathname === "/manage/content/pages/new" ? "page" : undefined} onClick={onNavigate}><Plus aria-hidden="true" /><span className="ib-admin-side__label">{t("manage.nav.addPage")}</span></Link>}
        </>,
    }));

    return <SideMenu
        asideRef={asideRef}
        modal={drawerOpen}
        className="ib-mass"
        ariaLabel={t("manage.nav.eventManagement")}
        navLabel={t("manage.nav.sections")}
        head={folded => <><EventTooltip content={t("manage.shell.toEventSiteHint")} className="event-manage-brand__tip" placement={folded ? "right" : "bottom"} off={!folded} silent>{() => <Link href="/" className="event-manage-brand" aria-label={t("manage.shell.toEventSiteHint")} onClick={onNavigate}><EventBrandLogo event={event} className="ib-admin-side__crest" /><div className="ib-admin-side__title"><b data-overflow-tip={event.Name}>{event.Name}</b><small>{status ?? t("manage.nav.eventManagement")}</small>{readOnly && <small className="event-manage-mode">{t("manage.shell.readOnly")}</small>}</div></Link>}</EventTooltip></>}
        items={top}
        groups={sections}
        allOpen={jury}
        activeGroupID={activeGroupID}
        // Pinned to the bottom: viewing as a participant, under a line the way back, under another the inbox and the account.
        ruledFoot
        foot={preview}
        pathname={pathname}
        // Platform staff and whoever came from the platform panel.
        back={platformHref ? {href: platformHref, label: t("ui.sideMenu.back.admin")} : null}
        account={desktop && account}
        foldable={desktop}
        compact={compact}
        storageKey={STORAGE_SIDE_COLLAPSED}
        labels={{fold: t("manage.shell.fold"), unfold: t("manage.shell.unfold"), close: t("manage.shell.closeMenu"), pin: t("ui.sideMenu.pin"), unpin: t("ui.sideMenu.unpin")}}
        onNavigate={onNavigate}
        // Only the phone drawer is closed by a button; a hidden one would still take its place in the head's row.
        onClose={drawerOpen ? onNavigate : undefined}
        closeIconClassName="h-[18px] w-[18px]"
        closeTip
        idPrefix="event-manage-group"
    />;
}
