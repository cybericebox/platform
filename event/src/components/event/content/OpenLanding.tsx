"use client";

import {useQuery} from "@tanstack/react-query";
import {getVisiblePage} from "@/api/clientEventPage";
import {ManageApiError} from "@/api/manage";
import {EventLoadError} from "@/components/event/EventLoadError";
import {useT} from "@/i18n/useT";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {EventLoading} from "../EventLoading";
import {BlocksAnnouncement} from "./BlocksAnnouncement";
import {ContentBlocks} from "./ContentBlocks";
import {LandingJoin} from "./LandingJoin";
import {NoMainPage} from "./NoMainPage";
import {ParticipantToTasks} from "./ParticipantToTasks";
import {LANDING_SLUG, useContentAtItsTime} from "./useContentAtItsTime";

// The main page of an event that runs but tells a stranger nothing (nobody registers there by themselves): the server
// had no event to draw, so the browser reads the published page with the session of the person let in.
export function OpenLanding({event}: {event: PublicEventInfo}) {
    const t = useT()
    const page = useQuery({
        queryKey: ["event-client-page", event.EventID, LANDING_SLUG, "session"],
        queryFn: async () => {
            const landing = await getVisiblePage(event.EventID, LANDING_SLUG);
            if (!landing) throw new ManageApiError(404);
            return landing;
        },
        retry: false,
    });
    const read = page.data;
    const serverNow = Date.parse(read?.ServerNow ?? "");
    const timed = useContentAtItsTime({
        eventID: event.EventID, slug: LANDING_SLUG, source: String(page.dataUpdatedAt),
        initial: read ? {document: read.Page.Document, variables: read.Variables, serverNow, nextChangeAt: read.NextChangeAt ?? null,
            clockOffset: Number.isFinite(serverNow) ? serverNow - page.dataUpdatedAt : undefined} : null,
        onLost: () => void page.refetch(),
    });
    if (page.isPending) return <EventLoading event={event} label={t("content.landing.loading")} />;
    if (page.isError || !timed.content) return <EventLoadError message={t("content.landing.failed")} error={page.error} onRetry={() => void page.refetch()} />;
    const {document, variables} = timed.content;
    if (!document.blocks.length) return <NoMainPage event={event} />;
    const joins = document.blocks.some(block => "action" in block && [block.action, block.secondaryAction].some(action => action?.kind === "join_event"));
    return <ParticipantToTasks eventID={event.EventID}><div className="event-landing ib-blocks">
        <ContentBlocks document={document} variables={variables} title={event.Name} coverImage={event.PreviewPicture} eventID={event.EventID} />
        <BlocksAnnouncement announced={timed.announced} />
        {!joins && <LandingJoin event={event} />}
    </div></ParticipantToTasks>;
}
