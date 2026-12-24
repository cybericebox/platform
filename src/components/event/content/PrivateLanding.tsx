"use client";

import { useT } from "@/i18n/useT"
import {useQuery} from "@tanstack/react-query";
import {EventLoadError} from "@/components/event/EventLoadError";
import {getManageContent} from "@/api/manage";
import {usePrivateEvent} from "@/components/event/PrivateEventBootstrap";
import {ContentBlocks} from "./ContentBlocks";
import {EventLoading} from "../EventLoading";

export function PrivateLanding() {
    const t = useT()
    const event = usePrivateEvent();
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
