"use client";

import {useQuery} from "@tanstack/react-query";
import {getRunPulse} from "@/api/manageRun";
import {useSignal} from "@/utils/signals";
import {safetyPollMs} from "@/utils/participantSignals";

export const pulseKey = (eventID: string) => ["event-now-pulse", eventID];

// One read for the page: the strip and every block use it (the same cache entry). Quiet on failure: the page works without it.
export function useRunPulse(eventID: string, enabled = true) {
    // With the signals of the answers and the labs the numbers are read when one says so.
    const activity = useSignal(eventID, "activity", enabled);
    const stands = useSignal(eventID, "stands", enabled);
    return useQuery({queryKey: pulseKey(eventID), queryFn: () => getRunPulse(eventID), enabled, retry: false, refetchInterval: activity && stands ? safetyPollMs : 15000, refetchOnWindowFocus: false});
}
