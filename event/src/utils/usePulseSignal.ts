"use client";

import {useEffect} from "react";
import {holdPulse, pulseNow} from "./pulse";
import {useSignal} from "./signals";

// With the stream watching it the header pulse is asked only when it says so, and once in a long while to be safe.
export const pulseSafetyMs = 300_000;

export function usePulseSignal(eventID: string | undefined, signedIn: boolean): void {
    const live = useSignal(eventID, "pulse", signedIn, () => { if (eventID) pulseNow(eventID); });
    useEffect(() => {
        if (!live || !eventID) return;
        const release = holdPulse(eventID);
        const safety = setInterval(() => pulseNow(eventID), pulseSafetyMs);
        return () => {
            clearInterval(safety);
            release();
        };
    }, [live, eventID]);
}
