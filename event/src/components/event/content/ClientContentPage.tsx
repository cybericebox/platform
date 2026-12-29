"use client";

import { useT } from "@/i18n/useT"
import {useParticipantPreview} from "../ParticipantPreview";
import {useQuery} from "@tanstack/react-query";
import {EventLoadError} from "@/components/event/EventLoadError";
import {z} from "zod";
import {getManageContent, getManagePage, ManageApiError} from "@/api/manage";
import {usePrivateEvent} from "@/components/event/PrivateEventBootstrap";
import {useManageAccess} from "../useManageAccess";
import {EventPageContentSchema, type EventPageContent} from "@/types/eventContent";
import {ContentBlocks} from "./ContentBlocks";
import {PageColumn} from "./PageColumn";
import {BlockingPageConfirm} from "../BlockingPageConfirm";
import {DemoPageConfirm} from "../demoGates";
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
    // A guest and a participant who is no staff manage nothing: the manage API is not asked for them.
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
            throw new ManageApiError(404);
        },
        enabled: !!eventID,
        retry: false,
    });
    // A manager-only page has no public response. Whether this person manages is asked only for a page that is missing
    // for them: a guest and a participant who is no staff are not asked for in the manage API.
    const missingForAll = !preview.active && page.error instanceof ManageApiError && [403, 404].includes(page.error.status);
    const manage = useManageAccess(eventID, missingForAll);
    // The site shows only the published version at its published address, never a draft.
    const managed = useQuery({
        queryKey: ["event-client-page", eventID, slug, "managed"],
        queryFn: async () => {
            const [found, content] = await Promise.all([getManagePage(eventID!, slug), getManageContent(eventID!)]);
            if (!found.PublishedAt || found.Slug !== slug) throw new ManageApiError(404);
            return {Page: found, Variables: content.Variables};
        },
        enabled: missingForAll && !!manage.data,
        retry: false,
    });
    const shown = missingForAll && manage.data ? managed : page;
    const read = shown.data;
    const serverNow = read && "ServerNow" in read ? Date.parse(read.ServerNow ?? "") : NaN;
    const timed = useContentAtItsTime({
        eventID: eventID ?? "", slug, source: `${slug}|${shown.dataUpdatedAt}`,
        initial: read ? {document: read.Page.Document, variables: read.Variables, serverNow, nextChangeAt: "NextChangeAt" in read ? read.NextChangeAt ?? null : null,
            clockOffset: Number.isFinite(serverNow) ? serverNow - shown.dataUpdatedAt : undefined} : null,
        onLost: () => void shown.refetch(),
    });
    if (!eventID || shown.isPending || missingForAll && manage.pending) return <EventLoading event={privateEvent} label={t("content.page.loading")} />;
    if (shown.isError) {
        const missing = shown.error instanceof ManageApiError && [403, 404].includes(shown.error.status);
        if (!missing) return <EventLoadError message={t("content.page.failed")} error={shown.error} onRetry={() => void shown.refetch()} />;
        return <NotFoundScreen block title={t("content.page.missing")} body={t("content.page.missingDescription")} />;
    }
    const awaits = !preview.active && "AwaitsConfirmation" in shown.data && shown.data.AwaitsConfirmation === true;
    const agreedAt = !preview.active && !awaits && "AgreedAt" in shown.data ? shown.data.AgreedAt ?? null : null;
    const blocks = <>
        <ContentBlocks document={timed.content!.document} variables={timed.content!.variables} title={shown.data.Page.Title} coverImage={privateEvent?.PreviewPicture} eventID={eventID} page={slug} />
        <BlocksAnnouncement announced={timed.announced} />
    </>;
    const foot = <>{preview.active && <DemoPageConfirm eventID={eventID} slug={slug} />}{(awaits || agreedAt) && <BlockingPageConfirm agreedAt={agreedAt} agreedLabel={"AgreedText" in shown.data ? shown.data.AgreedText : undefined} eventID={eventID} slug={slug} label={"AgreeText" in shown.data ? shown.data.AgreeText ?? "" : ""} align={"AgreeAlign" in shown.data ? shown.data.AgreeAlign : undefined} />}</>;
    return <PageColumn title={shown.data.Page.Title} document={timed.content!.document} foot={foot}>{blocks}</PageColumn>;
}
