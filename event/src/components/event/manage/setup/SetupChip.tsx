"use client";

import { useT } from "@/i18n/useT"
import {useSetup} from "./useSetup";

// What is left of the preparation, beside its item of the menu: nothing once all is done.
export function SetupCount({eventID}: {eventID: string}) {
    const t = useT()
    const setup = useSetup(eventID);
    if (!setup || setup.summary.complete) return null;
    const {done, total, blocked} = setup.summary;
    const label = t(blocked ? "manage.setup.chip.blocked" : "manage.setup.chip.progress", {done, total});
    return <span className={`ib-admin-side__count event-manage-prepare${blocked ? " is-blocked" : ""}`}>
        <span aria-hidden="true">{t("manage.setup.chip.count", {done, total})}</span><span className="ib-sr">{label}</span>
    </span>;
}
