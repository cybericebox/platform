"use client";

import { useT } from "@/i18n/useT"
import {useQuery} from "@tanstack/react-query";
import {EventLoadError} from "@/components/event/EventLoadError";
import {getManageContent} from "@/api/manage";
import {usePrivateEvent} from "@/components/event/PrivateEventBootstrap";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {openToParticipants} from "@/utils/eventOpen";
import {ContentBlocks} from "./ContentBlocks";
import {OpenLanding} from "./OpenLanding";
import {EventLoading} from "../EventLoading";

// The server had no event to draw: it is open and closed to strangers, or not open at all and seen by its staff only.
export function PrivateLanding() {
    const event = usePrivateEvent();
    return event && openToParticipants(event) ? <OpenLanding event={event} /> : <StaffLanding event={event} />;
}

function StaffLanding({event}: {event: PublicEventInfo | null}) {
    const t = useT()
    const content = useQuery({
        queryKey: ["event-management-content", event?.EventID],
        queryFn: () => getManageContent(event!.EventID),
        enabled: !!event,
        retry: false,
    });

    if (!event || content.isPending) return <EventLoading event={event} label={t("content.landing.loading")} />;
    if (content.isError) return <EventLoadError message={t("content.landing.failed")} error={content.error} onRetry={() => void content.refetch()} />;
    return <div className="event-landing ib-blocks">
        <ContentBlocks document={content.data.Landing} variables={content.data.Variables} title={event.Name} coverImage={event.PreviewPicture} eventID={event.EventID} />
    </div>;
}
