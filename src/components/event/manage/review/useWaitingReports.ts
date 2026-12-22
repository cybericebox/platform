"use client";

import {useQuery} from "@tanstack/react-query";
import {getReports, type Report} from "@/api/manageFairplay";
import {useAnalyticsAccess} from "../analytics/useAnalyticsAccess";

// Under the key of the reports list of «Чесна гра», so an answer given there refreshes the number at once.
export const waitingReportsKey = (eventID: string) => ["event-fairplay-reports", eventID, "waiting"] as const;
const none: Report[] = [];

// Appeals and problem reports still without an answer. The rule of the page itself: only the sensitive level of the
// analytics reads them, so nobody else sends a request. Quiet on failure, like the number of «На перевірці».
export function useWaitingReports(eventID: string, enabled = true): Report[] {
    const access = useAnalyticsAccess(eventID, enabled);
    const sensitive = !!access.data?.Sensitive;
    const reports = useQuery({queryKey: waitingReportsKey(eventID), queryFn: () => getReports(eventID, {status: "open"}), enabled: enabled && sensitive, retry: false, refetchInterval: 30000, refetchOnWindowFocus: false});
    return (sensitive ? reports.data : undefined) ?? none;
}
