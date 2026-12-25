"use client";

import { useT } from "@/i18n/useT"
import {useParticipantPreview} from "../ParticipantPreview";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {EventLoadError} from "@/components/event/EventLoadError";
import {z} from "zod";
import {getManageContent, getManagePage, ManageApiError} from "@/api/manage";
import {usePrivateEvent} from "@/components/event/PrivateEventBootstrap";
import {useParticipantContext} from "../ParticipantShell";
import {EventPageContentSchema, type EventPageContent} from "@/types/eventContent";
import {ContentBlocks} from "./ContentBlocks";
import {BlockingPageConfirm} from "../BlockingPageConfirm";
import {EventLoading} from "../EventLoading";
import {NotFoundScreen} from "../NotFoundScreen";
import {requireApiOrigin} from "@/utils/origins";
import {useContentAtItsTime} from "./useContentAtItsTime";
import {BlocksAnnouncement} from "./BlocksAnnouncement";

async function getVisiblePage(eventID: string, slug: string): Promise<EventPageContent | null> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/content/pages/${encodeURIComponent(slug)}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new ManageApiError(response.status, undefined, undefined, undefined, response.headers.get("X-Request-ID") ?? undefined);
    const body: unknown = await response.json();
    return z.object({Data: EventPageContentSchema}).parse(body).Data;
}

export function ClientContentPage({slug, publicEventID}: {slug: string; publicEventID?: string}) {
    const t = useT()
    const privateEvent = usePrivateEvent();
    const eventID = publicEventID ?? privateEvent?.EventID;
    const preview = useParticipantPreview(eventID);
    const participant = useParticipantContext();
    const queryClient = useQueryClient();
    const page = useQuery({
        queryKey: ["event-client-page", eventID, slug, preview.active ? preview.state!.status === 2 ? "preview-participant" : "preview-guest" : "session"],
        queryFn: async () => {
            if (preview.active) {
                const [managed, content] = await Promise.all([getManagePage(eventID!, slug), getManageContent(eventID!)]);
                if (!managed.PublishedAt || managed.Slug !== slug || managed.Visibility === 2 || managed.Visibility === 1 && preview.state!.status !== 2) throw new ManageApiError(404);
                return {Page: managed, Variables: content.Variables};
            }
            const visible = await getVisiblePage(eventID!, slug);
            if (visible) return visible;
            // A guest and a participant with an ordinary account manage nothing: the manage API is not asked for them.
            const viewer = queryClient.getQueryData<{Role?: string} | null>(["event-current-user"]);
            if (viewer === null || participant && viewer?.Role === "user") throw new ManageApiError(404);
            // A manager-only page has no public response. Manager access is
            // checked again by the API; the site shows only the published
            // version at its published address, never a draft.
            const [managed, content] = await Promise.all([
                getManagePage(eventID!, slug), getManageContent(eventID!),
            ]);
            if (!managed.PublishedAt || managed.Slug !== slug) throw new ManageApiError(404);
            return {Page: managed, Variables: content.Variables};
        },
        enabled: !!eventID,
        retry: false,
    });
    const read = page.data;
    const serverNow = read && "ServerNow" in read ? Date.parse(read.ServerNow ?? "") : NaN;
    const timed = useContentAtItsTime({
        eventID: eventID ?? "", slug, source: `${slug}|${page.dataUpdatedAt}`,
        initial: read ? {document: read.Page.Document, variables: read.Variables, serverNow, nextChangeAt: "NextChangeAt" in read ? read.NextChangeAt ?? null : null,
            clockOffset: Number.isFinite(serverNow) ? serverNow - page.dataUpdatedAt : undefined} : null,
        onLost: () => void page.refetch(),
    });
    if (!eventID || page.isPending) return <EventLoading event={privateEvent} label={t("content.page.loading")} />;
    if (page.isError) {
        const missing = page.error instanceof ManageApiError && [403, 404].includes(page.error.status);
        if (!missing) return <EventLoadError message={t("content.page.failed")} error={page.error} onRetry={() => void page.refetch()} />;
        return <NotFoundScreen block title={t("content.page.missing")} body={t("content.page.missingDescription")} />;
    }
    const awaits = !preview.active && "AwaitsConfirmation" in page.data && page.data.AwaitsConfirmation === true;
    const blocks = <>
        <ContentBlocks document={timed.content!.document} variables={timed.content!.variables} title={page.data.Page.Title} coverImage={privateEvent?.PreviewPicture} eventID={eventID} page={slug} />
        <BlocksAnnouncement announced={timed.announced} />
    </>;
    return awaits ? <>{blocks}<BlockingPageConfirm eventID={eventID} slug={slug} /></> : blocks;
}
