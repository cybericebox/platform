"use client";

import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {z} from "zod";
import {EventPageContentSchema, type ContentDocument, type ContentValue} from "@/types/eventContent";
import {requireApiOrigin} from "@/utils/origins";
import {useAtItsMoment} from "@/utils/useAtItsMoment";
import {afterSwap, beforeSwap, blockChange, preloadPictures, type BlockChange, type Held} from "./blockReveal";

export const LANDING_SLUG = "_landing";
const ANNOUNCED_MS = 5_000;

export type TimedContent = {
    document: ContentDocument;
    variables: Record<string, ContentValue>;
    // The server's clock when this content was read.
    serverNow: number;
    // The next moment the server has other blocks to give; null when none is known.
    nextChangeAt: string | null;
    // Server clock minus this one, taken when the content arrived; counted from serverNow when absent.
    clockOffset?: number;
};

const answerSchema = z.object({Data: EventPageContentSchema});

// Keeps a published page current at the moments its blocks open or close. The server alone decides what is in the page:
// nothing is sent before its time, the page only asks early and waits for the answer.
export function useContentAtItsTime({eventID, slug, source, initial, onLost}: {
    eventID: string;
    slug: string;
    // Changes when the content below is read anew: what was fetched over the older one is then dropped.
    source: string;
    initial: TimedContent | null;
    onLost: () => void;
}): {content: TimedContent | null; announced: boolean} {
    const [fetched, setFetched] = useState<{source: string; content: TimedContent} | null>(null);
    const [announced, setAnnounced] = useState(false);
    const content = fetched && fetched.source === source ? fetched.content : initial;
    const swap = useRef<{change: BlockChange; held: Held} | null>(null);
    useLayoutEffect(() => {
        const pending = swap.current;
        if (!pending) return;
        swap.current = null;
        afterSwap(pending.change, pending.held);
    }, [fetched]);

    const nextChangeAt = content?.nextChangeAt ?? null;
    useAtItsMoment({
        moment: nextChangeAt,
        source,
        clockOffset: () => content?.clockOffset ?? (content?.serverNow ?? Date.now()) - Date.now(),
        onLost,
        ask: async (at, signal) => {
            const url = `${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/content/pages/${encodeURIComponent(slug)}?at=${encodeURIComponent(at)}`;
            const response = await fetch(url, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}, signal});
            if (response.status === 403 || response.status === 404) return "lost";
            if (!response.ok) throw new Error(`Page unavailable: ${response.status}`);
            const data = answerSchema.parse(await response.json()).Data;
            const serverNow = Date.parse(data.ServerNow ?? "");
            return {serverNow, next: data.NextChangeAt ?? null, apply: async ({clockOffset, stopped}) => {
                // A moment already past is not waited for again; a moved one (earlier or later) is taken as it is.
                const next = data.NextChangeAt && Date.parse(data.NextChangeAt) > serverNow ? data.NextChangeAt : null;
                const previous = content!.document;
                const change = blockChange(previous, data.Page.Document);
                await preloadPictures(change.added);
                if (stopped()) return;
                const held = await beforeSwap(previous, change);
                if (stopped()) return;
                swap.current = {change, held};
                setFetched({source, content: {document: data.Page.Document, variables: data.Variables, serverNow, nextChangeAt: next, clockOffset}});
                if (change.added.length) setAnnounced(true);
            }};
        },
    });

    useEffect(() => {
        if (!announced) return;
        const timer = window.setTimeout(() => setAnnounced(false), ANNOUNCED_MS);
        return () => window.clearTimeout(timer);
    }, [announced]);

    return {content, announced};
}
