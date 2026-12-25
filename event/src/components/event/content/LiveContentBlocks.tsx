"use client";

import type {ContentImageDimensions} from "@/types/contentImages";
import {useEffect, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useRouter} from "next/navigation";
import {z} from "zod";
import {ContentValueSchema, type ContentDocument, type ContentValue} from "@/types/eventContent";
import {ContentBlocks} from "./ContentBlocks";
import {applyLifecycleBoundaries, nextContentRefreshAt} from "./contentRefresh";
import {LANDING_SLUG, useContentAtItsTime} from "./useContentAtItsTime";
import {BlocksAnnouncement} from "./BlocksAnnouncement";

const valuesSchema = z.object({Revision:z.string(),Variables: z.record(z.string(), ContentValueSchema)});

// Only these variables represent live statistics. Dates, registration and layout
// come from the versioned server snapshot, never from an independent count poll.
const liveVariableNames = new Set([
    "event.teamCount", "event.approvedTeamCount", "event.participantCount", "event.approvedParticipantCount",
    "event.challengeCount", "event.availableChallengeCount", "event.solvedChallengeCount", "event.solveCount", "event.registrationUnitCount",
]);

export function LiveContentBlocks({eventID, document: readDocument, initialVariables: readVariables, initialNow, nextChangeAt = null, coverImage, title, page, revision, imageDimensions}: {
    eventID: string;
    document: ContentDocument;
    initialVariables: Record<string, ContentValue>;
    initialNow: number;
    nextChangeAt?: string | null;
    coverImage?: string;
    title?: string;
    page?: string;
    revision?: string;
    imageDimensions?: ContentImageDimensions;
}) {
    // The server serializes this clock with the admitted document. Hydration
    // starts from the same instant, even when a lifecycle boundary just passed.
    const [now, setNow] = useState(initialNow);
    const router = useRouter();
    const timed = useContentAtItsTime({
        eventID, slug: page ?? LANDING_SLUG, source: `${revision}|${JSON.stringify(readDocument)}`,
        initial: {document: readDocument, variables: readVariables, serverNow: initialNow, nextChangeAt},
        onLost: () => router.refresh(),
    });
    // Always set: the content of the server render is there from the start.
    const {document, variables: initialVariables, serverNow} = timed.content!;
    const serializedDocument = JSON.stringify(document);
    const hasLiveValues = [...liveVariableNames].some(name => serializedDocument.includes(name));
    const values = useQuery({
        enabled: hasLiveValues,
        queryKey: ["public-content-values", eventID, page ?? "landing", revision],
        queryFn: async () => {
            const params = new URLSearchParams({eventId: eventID});
            if (page) params.set("page", page);
            const response = await fetch(`/api/content/values?${params}`, {cache: "no-store"});
            if (!response.ok) throw new Error(`Public values unavailable: ${response.status}`);
            const result = valuesSchema.parse(await response.json());
            if (result.Revision !== revision) throw new Error("Content source revision changed");
            return Object.fromEntries(Object.entries(result.Variables).filter(([name]) => liveVariableNames.has(name)));
        },
        initialData: Object.fromEntries(Object.entries(initialVariables).filter(([name]) => liveVariableNames.has(name))),
        staleTime: 60_000,
        refetchInterval: 60_000,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        retry: false,
    });

    useEffect(() => {
        const frame = requestAnimationFrame(() => setNow(Date.now()));
        return () => cancelAnimationFrame(frame);
    }, []);
    useEffect(() => {
        const next = nextContentRefreshAt(initialVariables, Date.now());
        if (next === null) return;
        let timer: number | undefined;
        const schedule = () => {
            const remaining = next - Date.now();
            if (remaining <= 0) {
                setNow(Date.now());
            } else {
                timer = window.setTimeout(schedule, Math.min(remaining, 2_147_483_647));
            }
        };
        schedule();
        return () => { if (timer !== undefined) window.clearTimeout(timer); };
    }, [initialVariables, now]);
    // A failed refresh keeps the last good values: one missed poll must not hide “Join”.
    const currentValues = applyLifecycleBoundaries({...initialVariables, ...values.data}, Math.max(serverNow, now), serverNow);
    return <>
        <ContentBlocks initialNow={initialNow} imageDimensions={imageDimensions} document={document} variables={currentValues} coverImage={coverImage} title={title} eventID={eventID} page={page} />
        <BlocksAnnouncement announced={timed.announced} />
    </>;
}
