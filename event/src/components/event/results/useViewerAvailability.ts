"use client";

import {useQuery} from "@tanstack/react-query";
import {getManageConfig} from "@/api/manage";
import {resultsAvailability, type ResultsAvailability} from "@/types/resultsAvailability";
import {previewResultsAvailability, useParticipantPreview} from "../ParticipantPreview";
import type {ResultsSource} from "./resultsEntry";

// «Who sees the results» for this viewer. «View as participant» reads with the organizer's session, so the answer for
// the simulated visitor comes from the event settings.
export function useViewerAvailability(eventID: string | undefined, source: ResultsSource | null): {availability: ResultsAvailability; preview: boolean; pending: boolean} {
    const preview = useParticipantPreview(eventID);
    const config = useQuery({
        queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID!),
        enabled: preview.active && !!eventID, retry: false, refetchOnWindowFocus: false,
    });
    const base = source ? resultsAvailability(source) : "hidden";
    if (!preview.active) return {availability: base, preview: false, pending: false};
    return {availability: previewResultsAvailability(base, preview.state!.status, config.data ?? null), preview: true, pending: config.isPending};
}
