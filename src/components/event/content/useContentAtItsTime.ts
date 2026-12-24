"use client";

import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {z} from "zod";
import {EventPageContentSchema, type ContentDocument, type ContentValue} from "@/types/eventContent";
import {requireApiOrigin} from "@/utils/origins";
import {jitter} from "@/utils/jitter";
import {afterSwap, beforeSwap, blockChange, preloadPictures, type BlockChange, type Held} from "./blockReveal";

export const LANDING_SLUG = "_landing";
// A page asks this long before the moment, each reader at its own instant; the server holds the answer until the moment.
export const AHEAD_MIN_MS = 2_000;
export const AHEAD_MAX_MS = 7_000;
const REQUEST_LIMIT_MS = 12_000;
const RETRY_MS = 1_000;
const ATTEMPTS = 5;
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
    const latest = useRef({content, onLost});
    const swap = useRef<{change: BlockChange; held: Held} | null>(null);
    useLayoutEffect(() => { latest.current = {content, onLost}; });
    useLayoutEffect(() => {
        const pending = swap.current;
        if (!pending) return;
        swap.current = null;
        afterSwap(pending.change, pending.held);
    }, [fetched]);

    const nextChangeAt = content?.nextChangeAt ?? null;
    useEffect(() => {
        const moment = nextChangeAt ? Date.parse(nextChangeAt) : NaN;
        const read = latest.current.content;
        if (!Number.isFinite(moment) || !read) return;
        let offset = read.clockOffset ?? read.serverNow - Date.now();
        const ahead = AHEAD_MIN_MS + Math.random() * (AHEAD_MAX_MS - AHEAD_MIN_MS);
        const left = () => moment - (Date.now() + offset);
        let stopped = false, running = false, done = false, attempts = 0;
        let timer: number | undefined;
        let request: AbortController | undefined;

        function arm(delay: number) {
            window.clearTimeout(timer);
            timer = window.setTimeout(plan, Math.min(delay, 2_147_483_647));
        }
        function plan() {
            if (stopped || done) return;
            const wait = left() - ahead;
            if (wait > 0) arm(wait);
            else void ask();
        }
        async function ask() {
            if (running) return;
            running = true;
            request = new AbortController();
            const limit = window.setTimeout(() => request?.abort(), REQUEST_LIMIT_MS);
            try {
                const url = `${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/content/pages/${encodeURIComponent(slug)}?at=${encodeURIComponent(nextChangeAt!)}`;
                const response = await fetch(url, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}, signal: request.signal});
                if (stopped) return;
                if (response.status === 403 || response.status === 404) {
                    done = true;
                    latest.current.onLost();
                    return;
                }
                if (!response.ok) throw new Error(`Page unavailable: ${response.status}`);
                const data = answerSchema.parse(await response.json()).Data;
                const serverNow = Date.parse(data.ServerNow ?? "");
                const receivedOffset = serverNow - Date.now();
                if (!Number.isFinite(serverNow)) throw new Error("Page answer without the server clock");
                if (serverNow < moment) {
                    // Asked too early for the server to hold: its clock is the one to count by.
                    offset = receivedOffset;
                    arm(Math.max(left() - AHEAD_MIN_MS, RETRY_MS));
                    return;
                }
                const next = data.NextChangeAt && Date.parse(data.NextChangeAt) > moment ? data.NextChangeAt : null;
                const previous = latest.current.content!.document;
                const change = blockChange(previous, data.Page.Document);
                await preloadPictures(change.added);
                if (stopped) return;
                const held = await beforeSwap(previous, change);
                if (stopped) return;
                done = true;
                swap.current = {change, held};
                setFetched({source, content: {document: data.Page.Document, variables: data.Variables, serverNow, nextChangeAt: next, clockOffset: receivedOffset}});
                if (change.added.length) setAnnounced(true);
            } catch {
                if (stopped) return;
                attempts++;
                if (attempts >= ATTEMPTS) {
                    done = true;
                    latest.current.onLost();
                    return;
                }
                arm(Math.max(left(), 0) + jitter(RETRY_MS * attempts));
            } finally {
                window.clearTimeout(limit);
                running = false;
            }
        }
        // A hidden tab or a sleeping computer runs timers late: on return the page is brought up to date at once.
        const back = () => {
            if (window.document.visibilityState !== "hidden" && !running) plan();
        };
        plan();
        window.document.addEventListener("visibilitychange", back);
        window.addEventListener("pageshow", back);
        return () => {
            stopped = true;
            request?.abort();
            window.clearTimeout(timer);
            window.document.removeEventListener("visibilitychange", back);
            window.removeEventListener("pageshow", back);
        };
    }, [eventID, slug, source, nextChangeAt]);

    useEffect(() => {
        if (!announced) return;
        const timer = window.setTimeout(() => setAnnounced(false), ANNOUNCED_MS);
        return () => window.clearTimeout(timer);
    }, [announced]);

    return {content, announced};
}
