"use client";

import {useEffect} from "react";
import {useQueryClient, type QueryKey} from "@tanstack/react-query";
import {setPanelParts} from "@/utils/panelStream";
import {useSignal} from "@/utils/signals";
import {usePulseSignal} from "@/utils/usePulseSignal";
import {pulseKey} from "./now/useRunPulse";
import {moduleShowingKey} from "./exercises/taskFlagKeys";
import {waitingReportsKey} from "./review/useWaitingReports";

// Analytics reads that do not move with what the participants do.
const stillAnalytics = new Set(["event-analytics-access", "event-analytics-report", "event-analytics-communications"]);

// The signals of the organisers' panel, mounted once over its pages: what one names is read again when it really
// changes, so the pages need not ask on a clock. A name the server refuses (a right not held) or a server without the
// stream leaves its pages to their own periods. True while the run of the event is watched.
export function useRunStream(eventID: string, enabled: boolean): boolean {
    const queryClient = useQueryClient();
    const reread = (...keys: QueryKey[]) => () => keys.forEach(queryKey => void queryClient.invalidateQueries({queryKey}));
    usePulseSignal(eventID, enabled);
    const run = useSignal(eventID, "run", enabled, reread(["event-management-run", eventID], ["event-management-lifecycle", eventID],
        ["event-management-schedule", eventID], ["event-management-stages", eventID], ["event-exercise-attachments", eventID], moduleShowingKey(eventID)));
    const showing = useSignal(eventID, "showing", enabled, reread(moduleShowingKey(eventID)));
    const reports = useSignal(eventID, "reports", enabled, reread(waitingReportsKey(eventID)));
    useSignal(eventID, "people", enabled, reread(["event-now-people", eventID], ["event-now-journal", eventID]));
    useSignal(eventID, "stands", enabled, reread(["event-management-labs", eventID], ["event-management-run", eventID], pulseKey(eventID)));
    // What «Підготовка» and the count on its menu item are built from.
    useSignal(eventID, "setup", enabled, reread(["event-management-config", eventID], ["event-management-lifecycle", eventID],
        ["event-exercise-attachments", eventID], ["event-exercise-boards", eventID], ["event-management-content", eventID],
        ["event-manage-mail", eventID], ["event-management-resources", eventID], ["event-management-staff", eventID]));
    useSignal(eventID, "activity", enabled, () => {
        reread(pulseKey(eventID), ["event-now-journal", eventID])();
        void queryClient.invalidateQueries({predicate: query => {
            const [name, id] = query.queryKey;
            return typeof name === "string" && name.startsWith("event-analytics-") && id === eventID && !stillAnalytics.has(name);
        }});
    });
    useEffect(() => {
        setPanelParts(eventID, {showing, reports});
        return () => setPanelParts(eventID, null);
    }, [eventID, showing, reports]);
    return run;
}
