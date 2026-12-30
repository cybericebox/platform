"use client";

import {useEffect, useRef, useState} from "react";
import {signalsFor} from "@ui/signals/client";
import {apiURL, type StreamMode} from "./eventStream";

export {signalsSignedOut} from "@ui/signals/client";

// How long a page says «connecting» before it says it asks by itself.
export const connectingMs = 3_000;

const eventSignals = (eventID: string) => signalsFor(`event:${eventID}`, names =>
    apiURL(`signals/live?site=event&event=${encodeURIComponent(eventID)}&want=${names.join(",")}`));

export type SignalName = "run" | "pulse" | "board" | "team" | "results"
    | "me" | "showing" | "reports" | "attempts" | "hints" | "people" | "stands" | "deliveries" | "activity" | "cases" | "journal" | "setup";

// Watches one signal of the event while enabled: changed() says «read it again», now. True while the stream watches it;
// while it does not, the page asks by its own clock.
export function useSignal(eventID: string | undefined, name: SignalName, enabled: boolean, changed: () => void = () => {}, alive?: () => void): boolean {
    const [live, setLive] = useState(false);
    const latest = useRef({changed, alive});
    useEffect(() => { latest.current = {changed, alive}; });
    useEffect(() => {
        if (!enabled || !eventID) return;
        const unwatch = eventSignals(eventID)?.watch(name, {changed: () => latest.current.changed(), alive: () => latest.current.alive?.(), live: setLive});
        return () => {
            unwatch?.();
            setLive(false);
        };
    }, [eventID, name, enabled]);
    return live;
}

// The same as the stream a page header tells about: live, still connecting, or left to the page's own clock.
export function useSignalStream(eventID: string, name: SignalName, changed: () => void): {mode: StreamMode; aliveAt: number} {
    const [aliveAt, setAliveAt] = useState(0);
    const [waited, setWaited] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setWaited(true), connectingMs);
        return () => clearTimeout(timer);
    }, []);
    const live = useSignal(eventID, name, true, changed, () => setAliveAt(Date.now()));
    return {mode: live ? "live" : waited ? "fallback" : "connecting", aliveAt};
}
