"use client";

import { useT } from "@/i18n/useT"
import {useQuery} from "@tanstack/react-query";
import {getManageLifecycle} from "@/api/manage";
import {useSetup} from "./useSetup";

// The preparation progress on the «Event preparation» item of the organiser menu: how many steps are done,
// red on a blocker, nothing once all is done or the event has started.
export function SetupCount({eventID}: {eventID: string}) {
    // Preparation ends at the start: from then on the number is gone (the checklist stays in the menu).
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
    return <span className={`ib-admin-side__count event-setup-count${blocked ? " is-blocked" : ""}`}>
        <span aria-hidden="true">{t("manage.setup.chip.count", {done, total})}</span>
        <span className="ib-sr">{t("manage.setup.chip.ariaLabel", {label})}</span>
    </span>;
}
