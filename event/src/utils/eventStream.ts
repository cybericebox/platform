"use client";

import {useEffect, useRef, useState} from "react";
import {apiOrigin} from "@/utils/origins";
import {jitter} from "@/utils/jitter";
import {heartbeatEvent, staleStreamMs} from "./streamTiming";

// SSE with a snapshot fallback: the stream only tells the page to reload.
// "live" — the stream is open; "fallback" — it failed repeatedly, poll instead.
export type StreamMode = "connecting" | "live" | "fallback";

export const streamFailureLimit = 3;

// A stream that fell back to polling keeps trying to reconnect this often.
export const fallbackRetryMs = 30_000;

export {heartbeatEvent, heartbeatMs, staleStreamMs} from "./streamTiming";

// 1 s, 2 s, 4 s … capped at 30 s between reconnects after errors.
export function reconnectDelay(failures: number): number {
    return Math.min(30_000, 1000 * 2 ** Math.max(0, failures - 1));
}

export function streamMode(failures: number, open: boolean): StreamMode {
    if (failures >= streamFailureLimit) return "fallback";
    return open ? "live" : "connecting";
}

// Coalesces bursts of stream events into one reload.
export function debounce(fn: () => void, wait: number): {call: () => void; cancel: () => void} {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return {
        call: () => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => { timer = null; fn(); }, wait);
        },
        cancel: () => { if (timer) clearTimeout(timer); timer = null; },
    };
}

export function apiURL(path: string): string | null {
    return apiOrigin ? `${apiOrigin}/api/${path}` : null;
}

// useEventStream opens url() while enabled and calls onChange (debounced) on
// every listed event. `reset` events (snapshot-required) close the stream;
// it reopens with a fresh url() after the reload. Errors back off with jitter
// and, after streamFailureLimit tries, the hook reports "fallback" so callers
// poll. With pauseWhenHidden the stream closes while the tab is hidden and,
// once it is shown again, reloads at once and reopens. A stream in fallback
// keeps retrying every fallbackRetryMs and goes live again when it opens.
// onAlive fires whenever the stream proves the page is current: on open, on
// every listed event and on the server heartbeat.
// With revisionOf the events are signals carrying a revision: only a revision not seen before reloads (the first one
// is what the page has just read by itself), and nothing else does — no reload on an error or on showing the tab.
export function useEventStream({url, events, resetEvents = [], onChange, onAlive, enabled, debounceMs = 1000, pauseWhenHidden = false, revisionOf, on}: {
    revisionOf?: (data: string) => string;
    // Other events of the same stream, given as they come; the set of names stays the same while the stream lives.
    on?: Record<string, (data: string) => void>;
    url: () => string | null;
    events: string[];
    resetEvents?: string[];
    onChange: () => void;
    onAlive?: () => void;
    enabled: boolean;
    debounceMs?: number;
    pauseWhenHidden?: boolean;
}): StreamMode {
    const [state, setState] = useState<{failures: number; open: boolean}>({failures: 0, open: false});
    const latest = useRef({url, onChange, onAlive, revisionOf, on});
    useEffect(() => { latest.current = {url, onChange, onAlive, revisionOf, on}; });
    const eventsKey = events.join(",");
    const resetKey = resetEvents.join(",");
    useEffect(() => {
        if (!enabled || typeof EventSource === "undefined") return;
        let source: EventSource | null = null;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let failures = 0;
        let stopped = false;
        let paused = false;
        let lastAlive = 0;
        let revision: string | undefined;
        // A failed or resumed stream reads once, unless its own revisions say what changed.
        const readAgain = () => { if (!latest.current.revisionOf) latest.current.onChange(); };
        const signal = (data: string) => {
            const read = latest.current.revisionOf;
            if (!read) return true;
            const next = read(data), first = revision === undefined, same = revision === next;
            revision = next;
            return !first && !same;
        };
        const reload = debounce(() => latest.current.onChange(), debounceMs);
        const close = () => { source?.close(); source = null; };
        const schedule = (delay: number) => { if (!stopped) timer = setTimeout(connect, delay); };
        function connect() {
            timer = null;
            const target = latest.current.url();
            if (!target || stopped || paused) return;
            source = new EventSource(target, {withCredentials: true});
            lastAlive = Date.now(); // a new connection gets a full staleStreamMs to speak
            const alive = () => { lastAlive = Date.now(); latest.current.onAlive?.(); };
            source.onopen = () => { failures = 0; setState({failures: 0, open: true}); alive(); };
            for (const name of eventsKey.split(",").filter(Boolean)) source.addEventListener(name, message => { if (signal((message as MessageEvent<string> | undefined)?.data ?? "")) reload.call(); alive(); });
            for (const name of Object.keys(latest.current.on ?? {})) source.addEventListener(name, message => { latest.current.on?.[name]?.((message as MessageEvent<string>).data); alive(); });
            source.addEventListener(heartbeatEvent, alive);
            for (const name of resetKey.split(",").filter(Boolean)) source.addEventListener(name, () => {
                close();
                setState(current => ({...current, open: false}));
                latest.current.onChange();
                schedule(jitter(1000));
            });
            source.onerror = () => fail();
        }
        // A broken connection: count a failure, reload and retry later.
        function fail() {
            close();
            failures += 1;
            setState({failures, open: false});
            readAgain();
            schedule(jitter(failures < streamFailureLimit ? reconnectDelay(failures) : fallbackRetryMs));
        }
        // Watchdog: an open stream with no event or heartbeat for
        // staleStreamMs is dead even if the browser has not noticed.
        const watchdog = setInterval(() => {
            if (source && lastAlive > 0 && Date.now() - lastAlive > staleStreamMs) fail();
        }, 5000);
        const onVisibility = () => {
            if (document.hidden) {
                paused = true;
                reload.cancel();
                if (timer) clearTimeout(timer);
                timer = null;
                close();
                setState(current => ({...current, open: false}));
                return;
            }
            if (!paused) return;
            // Shown again: reload now, then reopen from the fresh snapshot
            // (a stream that fell back to polling gets another chance).
            paused = false;
            failures = 0;
            setState({failures: 0, open: false});
            readAgain();
            schedule(jitter(1000));
        };
        if (pauseWhenHidden) {
            document.addEventListener("visibilitychange", onVisibility);
            paused = document.hidden;
        }
        connect();
        return () => {
            stopped = true;
            clearInterval(watchdog);
            if (pauseWhenHidden) document.removeEventListener("visibilitychange", onVisibility);
            reload.cancel(); if (timer) clearTimeout(timer); close(); setState({failures: 0, open: false});
        };
    }, [enabled, eventsKey, resetKey, debounceMs, pauseWhenHidden]);
    return streamMode(state.failures, state.open);
}
