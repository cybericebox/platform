"use client";

import {useEffect, useMemo, useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {getClientEventInfo} from "@/api/clientEventInfo";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {jitter} from "@/utils/jitter";

// How often a waiting participant asks whether the organizer moved the start or pressed the button.
export const scheduleEveryMs = 15_000;
// The pages of one event ask over this window after the start, never all in the same second.
export const startSpreadMs = 3_000;
const retryMs = 2_000;
const retryCapMs = 10_000;

export const eventStarted = (event: {Status?: number}) => (event.Status ?? 0) >= 2;

// The wait before the next question: a shared period while the start is far, a moment after it when it is near,
// then retries (the button not pressed yet, or a browser clock ahead of the server).
export function scheduleDelay(start: number, now: number, tries: number, random: () => number = Math.random): number {
    if (start > now) return Math.min(jitter(scheduleEveryMs, random), start - now + 300 + Math.round(random() * startSpreadMs));
    if (tries === 0) return 300 + Math.round(random() * startSpreadMs);
    return jitter(Math.min(retryCapMs, retryMs * 2 ** (tries - 1)), random);
}

type Schedule = Pick<PublicEventInfo, "EventID" | "StartTime" | "FinishTime" | "Status">;

// The event of an open participant page with the schedule as the server has it now. Until the server says the event has
// started, the page keeps asking (also in a background tab); at the start it reads the team and the tasks again.
export function useLiveSchedule(event: PublicEventInfo | null, enabled: boolean): PublicEventInfo | null {
    const queryClient = useQueryClient();
    const [schedule, setSchedule] = useState<Schedule | null>(null);
    const eventID = event?.EventID;
    const initialStart = event?.StartTime;
    const waiting = enabled && !!event && !eventStarted(event);

    useEffect(() => {
        if (!waiting || !eventID || !initialStart) return;
        let start = Date.parse(initialStart);
        let tries = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let asking = false;
        let done = false;
        const reread = (keys: string[]) => keys.forEach(key => void queryClient.invalidateQueries({queryKey: [key, eventID]}));
        const arm = (delay: number) => {
            clearTimeout(timer);
            if (!done) timer = setTimeout(() => void ask(), delay);
        };
        async function ask() {
            if (asking) return;
            asking = true;
            try {
                const next = await getClientEventInfo();
                if (done) return;
                const moved = Date.parse(next.StartTime);
                if (moved !== start) tries = 0;
                start = moved;
                setSchedule({EventID: next.EventID, StartTime: next.StartTime, FinishTime: next.FinishTime, Status: next.Status});
                if (eventStarted(next)) {
                    done = true;
                    reread(["event-participant-info", "event-own-team", "event-participation", "event-own-challenges"]);
                }
            } catch {
                // The schedule is unreadable: past the known start the team is read again anyway.
                if (!done && Date.now() >= start) reread(["event-own-team", "event-own-challenges"]);
            } finally {
                asking = false;
            }
            const now = Date.now();
            if (now >= start) tries += 1;
            arm(scheduleDelay(start, now, tries));
        }
        const onVisible = () => { if (document.visibilityState === "visible") arm(Math.round(Math.random() * 1_000)); };
        document.addEventListener("visibilitychange", onVisible);
        arm(scheduleDelay(start, Date.now(), 0));
        return () => {
            done = true;
            clearTimeout(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [waiting, eventID, initialStart, queryClient]);

    return useMemo(() => event && schedule?.EventID === event.EventID ? {...event, ...schedule} : event, [event, schedule]);
}
