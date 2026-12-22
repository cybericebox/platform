"use client";

import {useQuery} from "@tanstack/react-query";
import {getRunPulse} from "@/api/manageRun";

export const pulseKey = (eventID: string) => ["event-now-pulse", eventID];

// One read for the page: the strip and every block use it (the same cache entry). Quiet on failure: the page works without it.
export function useRunPulse(eventID: string, enabled = true) {
    return useQuery({queryKey: pulseKey(eventID), queryFn: () => getRunPulse(eventID), enabled, retry: false, refetchInterval: 15000, refetchOnWindowFocus: false});
}
