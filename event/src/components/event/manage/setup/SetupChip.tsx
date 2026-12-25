"use client";

import { useT } from "@/i18n/useT"
import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {getManageLifecycle} from "@/api/manage";
import {useSetup} from "./useSetup";

// The preparation progress in the top bar: there only while something is missing, red on a blocker, a link to the
// preparation page; nothing once all is done or the event has started.
export function SetupCount({eventID}: {eventID: string}) {
    // Preparation ends at the start: from then on it is gone.
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false, refetchInterval: 60000});
    const status = lifecycle.data?.Status;
    return status === "not_published" || status === "published" ? <PreparationCount eventID={eventID} /> : null;
}

function PreparationCount({eventID}: {eventID: string}) {
    const t = useT()
    const setup = useSetup(eventID);
    if (!setup || setup.summary.complete) return null;
    const {done, total, blocked} = setup.summary;
    const label = t(blocked ? "manage.setup.chip.blocked" : "manage.setup.chip.progress", {done, total});
    return <Link className={`event-bar-chip event-bar-setup${blocked ? " is-blocked" : ""}`} href="/manage" aria-label={t("manage.setup.chip.ariaLabel", {label})}>
        <span className="event-bar-setup__label">{label}</span>
        <span className="event-bar-setup__count" aria-hidden="true">{t("manage.setup.chip.count", {done, total})}</span>
    </Link>;
}
