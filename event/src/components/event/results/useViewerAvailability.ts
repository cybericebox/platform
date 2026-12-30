"use client";

import {resultsAvailability, type ResultsAvailability} from "@/types/resultsAvailability";
import {useParticipantPreview} from "../ParticipantPreview";
import type {ResultsSource} from "./resultsEntry";

// «Who sees the results» for this viewer. The demonstration shows its own table, whatever the event chose.
export function useViewerAvailability(eventID: string | undefined, source: ResultsSource | null): {availability: ResultsAvailability; preview: boolean; pending: boolean} {
    const preview = useParticipantPreview(eventID);
    if (preview.active) return {availability: "available", preview: true, pending: false};
    return {availability: source ? resultsAvailability(source) : "hidden", preview: false, pending: false};
}
