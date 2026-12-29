"use client";

import {useSignal} from "@/utils/signals";
import {safetyPollMs} from "@/utils/participantSignals";
import { useT } from "@/i18n/useT"
import {useEffect, useState, type ReactNode, type RefObject} from "react";
import {useQuery} from "@tanstack/react-query";
import {Menu, X} from "lucide-react";
import {getManageLifecycle} from "@/api/manage";
import {formatDuration} from "./analytics/tasks/tasksModel";

// The state of the event, told by the schedule; while it runs, with the time left.
// `short`: the one word of the state (the head of the menu), without the time left.
export function EventState({eventID, short = false}: {eventID: string; short?: boolean}) {
    const t = useT()
    // The run signal tells when it moves.
    const runSignalled = useSignal(eventID, "run", true);
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false, refetchInterval: runSignalled ? safetyPollMs : 60000});
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 30000);
        return () => clearInterval(timer);
    }, []);
    if (!lifecycle.data) return null;
    const {Status, FinishAt} = lifecycle.data;
    const left = Status === "started" && FinishAt ? Math.floor((Date.parse(FinishAt) - now) / 60000) * 60 : 0;
    return <span className="event-manage-state">{left > 0 && !short ? t("manage.topbar.timeLeft", {time: formatDuration(left)}) : t(`manage.schedule.status.${Status}`)}</span>;
}

// The top bar of the organiser panel on a phone (a wide screen has none: all of it is in the side menu).
export function ManagerTopBar({title, account, drawerOpen, onMenu, menuRef, titleRef, actionsRef}: {
    title: string;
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
            {account}
        </div>
    </header>;
}
