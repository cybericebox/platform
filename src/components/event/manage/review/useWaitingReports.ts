"use client";

import {useContext} from "react";
import {useQuery} from "@tanstack/react-query";
import {getReports, type Report} from "@/api/manageFairplay";
import {useAnalyticsAccess} from "../analytics/useAnalyticsAccess";
import {ManagerContext} from "../managerContext";

// Under the key of the reports list of «Чесна гра», so an answer given there refreshes the number at once.
export const waitingReportsKey = (eventID: string) => ["event-fairplay-reports", eventID, "waiting"] as const;
const none: Report[] = [];
// The key the list of reports is served by; a juror holds it and no analytics.
const READ_KEY = "event.stats.sensitive.read";

// Appeals and problem reports still without an answer. The rule of the page itself: whoever may not read them sends no
// request. Without a list of keys (an older backend) the sensitive level of the analytics decides, as in the menu.
// Quiet on failure, like the number of «На перевірці».
export function useWaitingReports(eventID: string, {enabled = true, keys}: {enabled?: boolean; keys?: string[]} = {}): Report[] {
    const context = useContext(ManagerContext);
    const held = keys ?? context?.keys;
    const access = useAnalyticsAccess(eventID, enabled && !held);
    const allowed = held ? held.includes(READ_KEY) : !!access.data?.Sensitive;
    const reports = useQuery({queryKey: waitingReportsKey(eventID), queryFn: () => getReports(eventID, {status: "open"}), enabled: enabled && allowed, retry: false, refetchInterval: 30000, refetchOnWindowFocus: false});
    return (allowed ? reports.data : undefined) ?? none;
}
