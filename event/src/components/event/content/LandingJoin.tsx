"use client";

import type {PublicEventInfo} from "@/types/publicEventInfo";
import {useT} from "@/i18n/useT";
import {ActionBlock} from "./ActionBlock";

export function LandingJoin({event}: {event: PublicEventInfo}) {
    const t = useT()
    return <ActionBlock id="event-join" title="" text="" alignment="center" actions={[{label: t("content.landing.join"), kind: "join_event"}]} registrationOpen={event.RegistrationOpen ?? event.Registration !== 0} joinPolicy="" startAt={event.StartTime} finishAt={event.FinishTime ?? ""} eventID={event.EventID} />;
}
