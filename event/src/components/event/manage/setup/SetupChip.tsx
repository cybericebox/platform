"use client";

import { useT } from "@/i18n/useT"
import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {getManageLifecycle} from "@/api/manage";
import {useSetup} from "./useSetup";
import "./setup.css";

// The setup progress in the top bar of every /manage page. It turns to a warning
// on a blocker, links to the wizard, and goes quiet once all is done and published.
export function SetupChip({eventID}: {eventID: string}) {
    // Preparation ends at the start: from then on the chip is gone (the checklist stays in the menu).
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false, refetchInterval: 60000});
    const status = lifecycle.data?.Status;
    return status === "not_published" || status === "published" ? <PreparationChip eventID={eventID} /> : null;
}

function PreparationChip({eventID}: {eventID: string}) {
    const t = useT()
    const setup = useSetup(eventID);
    if (!setup) return null;
    const {done, total, blocked, complete} = setup.summary;
    const state = blocked ? "blocked" : complete ? "done" : "todo";
    const label = complete ? t("manage.setup.chip.done") : t(blocked ? "manage.setup.chip.blocked" : "manage.setup.chip.progress", {done, total});
    return <Link className={`event-setup-chip is-${state}`} href="/manage" aria-label={t("manage.setup.chip.ariaLabel", {label})}>
        <span className="event-setup-chip__label">{label}</span>
        {!complete && <span className="event-setup-chip__count" aria-hidden="true">{t("manage.setup.chip.count", {done, total})}</span>}
        {!complete && <span className="event-setup-chip__track" aria-hidden="true"><span style={{width: `${total === 0 ? 0 : Math.round(done / total * 100)}%`}} /></span>}
    </Link>;
}
