"use client";

import {useState} from "react";
import {useManager} from "@/components/event/manage/ManagerShell";
import {useSignal} from "@/utils/signals";
import {safetyPollMs} from "@/utils/participantSignals";

// How an analytics page reads its data. While the event runs a signal says when the numbers moved (at most every half
// a minute); without the signals the page asks on the period the header names. After the finish
// the numbers move only by a correction of the organisers: the page reads them when it is opened and when the person
// comes back to it, and says nothing about a period.
export function useAnalyticsFreshness(seconds: number) {
    const {event} = useManager();
    const [openedAt] = useState(() => Date.now());
    const over = !!event.FinishTime && Date.parse(event.FinishTime) <= openedAt;
    const signalled = useSignal(event.EventID, "activity", !over);
    return {
        over,
        signalled,
        read: over
            ? {refetchInterval: false as const, refetchOnMount: "always" as const, refetchOnWindowFocus: "always" as const}
            : {refetchInterval: signalled ? safetyPollMs : seconds * 1000, refetchOnWindowFocus: false as const},
    };
}
