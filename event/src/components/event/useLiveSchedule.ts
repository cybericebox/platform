"use client";

import {useEffect, useMemo, useRef, useState} from "react";
import {useSignal} from "@/utils/signals";
import {useRouter} from "next/navigation";
import {useQueryClient} from "@tanstack/react-query";
import {getClientEventInfo} from "@/api/clientEventInfo";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {jitter} from "@/utils/jitter";

// How often a waiting participant asks whether the organizer moved the start or pressed the button.
export const scheduleEveryMs = 15_000;
// The same once the event runs (the finish may move), and after it has finished.
export const runningEveryMs = 30_000;
export const finishedEveryMs = 60_000;
// With the stream of the run open (a participant, a visible tab) a change comes by itself: the question is only a net.
export const streamedEveryMs = 300_000;
// The pages of one event ask over this window after a known moment, never all in the same second.
export const startSpreadMs = 3_000;
const retryMs = 2_000;
const retryCapMs = 10_000;

export const eventStarted = (event: {Status?: number}) => (event.Status ?? 0) >= 2;

// The wait before the next question: a shared period while the start is far, a moment after it when it is near,
// then retries (the button not pressed yet, or a browser clock ahead of the server).
export function scheduleDelay(start: number, now: number, tries: number, random: () => number = Math.random, every: number = scheduleEveryMs): number {
    if (start > now) return Math.min(jitter(every, random), start - now + 300 + Math.round(random() * startSpreadMs));
    if (tries === 0) return 300 + Math.round(random() * startSpreadMs);
    return jitter(Math.min(retryCapMs, retryMs * 2 ** (tries - 1)), random);
}

// The same for a started event: a shared period, a moment after the finish when it is near.
export function runningDelay(finish: number, now: number, random: () => number = Math.random, every: number = runningEveryMs): number {
    if (finish > now) return Math.min(jitter(every, random), finish - now + 300 + Math.round(random() * startSpreadMs));
    return jitter(Number.isNaN(finish) ? every : Math.max(every, finishedEveryMs), random);
}

type Schedule = Pick<PublicEventInfo, "EventID" | "StartTime" | "FinishTime" | "Status">;

const moment = (value: string | null | undefined) => value ? Date.parse(value) : Number.NaN;
const keyOf = (event: {StartTime: string; FinishTime: string | null; Status?: number}) => `${event.StartTime}|${event.FinishTime}|${event.Status}`;

// What a moved schedule or a change of the run makes stale.
const scheduleKeys = ["event-participant-info", "event-own-team", "event-participation", "event-participation-stats", "event-own-challenges", "event-client-page"];

// The event of an open page with the schedule as the server has it now. The page keeps asking, before the start also
// in a background tab, after it only while visible. A moved start or finish renders the server's content again; a start
// reads the team and the tasks again. `streamed`: an approved participant follows the stream of the run as well, so a
// press or a new time comes at once and the page asks rarely.
export function useLiveSchedule(event: PublicEventInfo | null, enabled: boolean, streamed = false): PublicEventInfo | null {
    const queryClient = useQueryClient();
    const router = useRouter();
    // What the server rendered the page with: a newer render wins over what was asked before it.
    const rendered = event ? keyOf(event) : "";
    const [seen, setSeen] = useState<{rendered: string; schedule: Schedule} | null>(null);
    const eventID = event?.EventID;
    const live = useRef(false);
    const control = useRef<{rearm: () => void; changed: () => void} | null>(null);
    const watching = useSignal(eventID, "run", enabled && streamed, () => control.current?.changed());
    useEffect(() => {
        live.current = watching;
        control.current?.rearm();
    }, [watching]);

    useEffect(() => {
        if (!enabled || !eventID || !rendered) return;
        const [initialStart, initialFinish, initialStatus] = rendered.split("|");
        let start = moment(initialStart);
        let finish = moment(initialFinish);
        let status = Number(initialStatus);
        let running = eventStarted({Status: status});
        let tries = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let asking = false;
        let done = false;
        const reread = (keys: string[]) => keys.forEach(key => void queryClient.invalidateQueries({queryKey: [key, eventID]}));
        const nextDelay = () => running
            ? runningDelay(finish, Date.now(), Math.random, live.current ? streamedEveryMs : runningEveryMs)
            : scheduleDelay(start, Date.now(), tries, Math.random, live.current ? streamedEveryMs : scheduleEveryMs);
        const arm = (delay: number) => {
            clearTimeout(timer);
            if (!done) timer = setTimeout(() => void ask(), delay);
        };
        async function ask() {
            if (asking) return;
            if (running && document.visibilityState === "hidden") return arm(nextDelay());
            asking = true;
            try {
                const next = await getClientEventInfo();
                if (done) return;
                const nextStart = moment(next.StartTime);
                const nextFinish = moment(next.FinishTime);
                const moved = nextStart !== start || !Object.is(nextFinish, finish);
                if (nextStart !== start) tries = 0;
                start = nextStart;
                finish = nextFinish;
                const opened = !running && eventStarted(next);
                const closed = running && !eventStarted(next);
                running = eventStarted(next);
                // The finish changes what pages may show too, with neither time moved.
                const advanced = Number(next.Status) !== status;
                status = Number(next.Status);
                setSeen({rendered, schedule: {EventID: next.EventID, StartTime: next.StartTime, FinishTime: next.FinishTime, Status: next.Status}});
                if (moved || opened || closed || advanced) reread(scheduleKeys);
                if (moved) router.refresh();
            } catch {
                // The schedule is unreadable: past the known start the team is read again anyway.
                if (!done && !running && Date.now() >= start) reread(["event-own-team", "event-own-challenges"]);
            } finally {
                asking = false;
            }
            if (!running && Date.now() >= start) tries += 1;
            arm(nextDelay());
        }
        const onVisible = () => { if (document.visibilityState === "visible") arm(Math.round(Math.random() * 1_000)); };
        document.addEventListener("visibilitychange", onVisible);
        arm(nextDelay());
        // A part, its times or a task opened by the button may change with the schedule of the event as it was: what
        // the run names is read again, and then the schedule. Everyone hears it at once, so each waits its own moment.
        let spread: ReturnType<typeof setTimeout> | undefined;
        control.current = {
            rearm: () => arm(nextDelay()),
            changed: () => {
                clearTimeout(spread);
                spread = setTimeout(() => { reread(scheduleKeys); void ask(); }, Math.round(Math.random() * startSpreadMs));
            },
        };
        return () => {
            done = true;
            control.current = null;
            clearTimeout(spread);
            clearTimeout(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [enabled, eventID, rendered, queryClient, router]);

    return useMemo(() => event && seen?.rendered === rendered && seen.schedule.EventID === event.EventID ? {...event, ...seen.schedule} : event, [event, seen, rendered]);
}
