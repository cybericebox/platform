"use client";

import {useContext} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getReportsPage, type Report} from "@/api/manageFairplay";
import {usePanelParts} from "@/utils/panelStream";
import {useAnalyticsAccess} from "../analytics/useAnalyticsAccess";
import {ManagerContext} from "../managerContext";

// Under the key of the reports list of «Чесна гра», so an answer given there refreshes the number at once.
export const waitingReportsKey = (eventID: string) => ["event-fairplay-reports", eventID, "waiting"] as const;
// The newest of them and how many wait in all.
export type WaitingReports = {items: Report[]; total: number};
const none: WaitingReports = {items: [], total: 0};
async function waiting(eventID: string): Promise<WaitingReports> {
    const answer = await getReportsPage(eventID, {page: 1, pageSize: 100, status: ["open"]});
    return {items: answer.Items, total: answer.Total};
}
// The key the list of reports is served by; a juror holds it and no analytics.
const READ_KEY = "event.stats.sensitive.read";

// Appeals and problem reports still without an answer. The rule of the page itself: whoever may not read them sends no
// request. Without a list of keys (an older backend) the sensitive level of the analytics decides, as in the menu.
// Quiet on failure.
export function useWaitingReports(eventID: string, {enabled = true, keys}: {enabled?: boolean; keys?: string[]} = {}): WaitingReports {
    const context = useContext(ManagerContext);
    const client = useQueryClient();
    const held = keys ?? context?.keys;
    const access = useAnalyticsAccess(eventID, enabled && !held);
    const allowed = held ? held.includes(READ_KEY) : !!access.data?.Sensitive;
    // The stream of the panel tells when they change.
    const streamed = usePanelParts(eventID).reports;
    const reports = useQuery({queryKey: waitingReportsKey(eventID), queryFn: () => waiting(eventID), enabled: enabled && allowed, retry: false, refetchOnWindowFocus: false,
        // Before the start there is next to nothing to complain about.
        refetchInterval: () => {
            if (streamed) return false;
            const status = client.getQueryData<{Status?: string}>(["event-management-lifecycle", eventID])?.Status;
            return status === "not_published" || status === "published" ? 120_000 : 30_000;
        }});
    return (allowed ? reports.data : undefined) ?? none;
}
