"use client";

import {useEffect, useLayoutEffect, useRef} from "react";
import {jitter} from "@/utils/jitter";

// A page asks this long before the moment, each reader at its own instant; the server holds the answer until the moment.
export const AHEAD_MIN_MS = 2_000;
export const AHEAD_MAX_MS = 7_000;
const REQUEST_LIMIT_MS = 12_000;
const RETRY_MS = 1_000;
const ATTEMPTS = 5;

export type MomentAnswer = {
    // The server's clock of the answer.
    serverNow: number;
    // The moment the answer announces next.
    next: string | null;
    // Shows the answer. clockOffset is the server clock minus this one, taken when it arrived; stopped tells that the
    // page moved on meanwhile.
    apply: (next: {clockOffset: number; stopped: () => boolean}) => void | Promise<void>;
};

// Reads what the server has for a moment it announced: nothing comes before its time, the page only asks early and
// waits for the answer.
export function useAtItsMoment({moment, source, clockOffset, ask, onLost}: {
    // The announced moment (ISO); null when there is none.
    moment: string | null;
    // Changes when what is on screen is read anew.
    source: string;
    // Server clock minus this one.
    clockOffset: () => number;
    // "lost": the reader may not read it any more.
    ask: (at: string, signal: AbortSignal) => Promise<MomentAnswer | "lost">;
    onLost: () => void;
}) {
    const latest = useRef({clockOffset, ask, onLost});
    useLayoutEffect(() => { latest.current = {clockOffset, ask, onLost}; });

    useEffect(() => {
        const at = moment ? Date.parse(moment) : NaN;
        if (!moment || !Number.isFinite(at)) return;
        let offset = latest.current.clockOffset();
        const ahead = AHEAD_MIN_MS + Math.random() * (AHEAD_MAX_MS - AHEAD_MIN_MS);
        const left = () => at - (Date.now() + offset);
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
            else void read();
        }
        function lose() {
            done = true;
            latest.current.onLost();
        }
        async function read() {
            if (running) return;
            running = true;
            request = new AbortController();
            const limit = window.setTimeout(() => request?.abort(), REQUEST_LIMIT_MS);
            try {
                const answer = await latest.current.ask(moment!, request.signal);
                if (stopped) return;
                if (answer === "lost") {
                    lose();
                    return;
                }
                if (!Number.isFinite(answer.serverNow)) throw new Error("Answer without the server clock");
                const received = answer.serverNow - Date.now();
                if (answer.serverNow < at && answer.next === moment) {
                    // Answered before the moment (the server did not hold the read): its clock is the one to count by.
                    offset = received;
                    arm(Math.max(left() - AHEAD_MIN_MS, RETRY_MS));
                    return;
                }
                await answer.apply({clockOffset: received, stopped: () => stopped});
                done = true;
            } catch {
                if (stopped) return;
                attempts++;
                if (attempts >= ATTEMPTS) lose();
                else arm(Math.max(left(), 0) + jitter(RETRY_MS * attempts));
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
    }, [moment, source]);
}
