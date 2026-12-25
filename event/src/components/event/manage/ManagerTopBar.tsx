"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useState, type ReactNode, type RefObject} from "react";
import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {Menu, X} from "lucide-react";
import {getManageLifecycle, type ManageLifecycle} from "@/api/manage";
import {formatDuration} from "./analytics/tasks/tasksModel";
import {SetupCount} from "./setup/SetupChip";

// The state of the event, told by the schedule; while it runs, with the time left. Before the start it leads to the
// preparation, after it to «Now».
function EventState({eventID}: {eventID: string}) {
    const t = useT()
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false, refetchInterval: 60000});
    return lifecycle.data ? <StateLink lifecycle={lifecycle.data} label={t(`manage.schedule.status.${lifecycle.data.Status}`)} /> : null;
}

function StateLink({lifecycle: {Status, FinishAt}, label}: {lifecycle: ManageLifecycle; label: string}) {
    const t = useT()
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 30000);
        return () => clearInterval(timer);
    }, []);
    const left = Status === "started" && FinishAt ? Math.floor((Date.parse(FinishAt) - now) / 60000) * 60 : 0;
    const before = Status === "not_published" || Status === "published";
    return <Link className={`event-bar-chip event-bar-state is-${Status}`} href={before ? "/manage" : "/manage/now"}>{left > 0 ? t("manage.topbar.timeLeft", {time: formatDuration(left)}) : label}</Link>;
}

// The top bar of the organiser panel: only what concerns the whole event and is seen from every page. The page's one
// title stands here; page actions stay in the page. The bell and the account are in the side menu (on a phone, here).
export function ManagerTopBar({title, eventID, jury, preview, account, drawerOpen, onMenu, menuRef, titleRef, actionsRef}: {
    title: string;
    eventID: string;
    // A juror sees the title only: the rest is the organiser's.
    jury: boolean;
    preview?: ReactNode;
    account?: ReactNode;
    drawerOpen: boolean;
    onMenu: () => void;
    menuRef: RefObject<HTMLButtonElement | null>;
    titleRef: RefObject<HTMLParagraphElement | null>;
    actionsRef: RefObject<HTMLDivElement | null>;
}) {
    const t = useT()
    return <header className="ib-topbar">
        <button ref={menuRef} className="ib-topbar__icon-btn ib-topbar__menu" type="button" aria-label={drawerOpen ? t("manage.shell.closeMenu") : t("manage.shell.openMenu")} aria-expanded={drawerOpen} onClick={onMenu}>{drawerOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}</button>
        {/* the page keeps its own heading for screen readers, so this line is not a second one */}
        <p ref={titleRef} className="ib-topbar__title">{title}</p>
        <div ref={actionsRef} className="ib-topbar__actions">
            {!jury && <><EventState eventID={eventID} /><SetupCount eventID={eventID} /></>}
            {preview}
            {account}
        </div>
    </header>;
}
