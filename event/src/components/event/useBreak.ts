"use client";

import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getOwnBoard} from "@/api/participantChallenges";
import {getRunState} from "@/api/manageRun";
import {reconcileBoard} from "./challenges/labLifecycleCache";
import {useParticipantPreview} from "./ParticipantPreview";
import {useTasksGate} from "./useTasksGate";

// The start of the next part while the event is between parts, null otherwise. A participant reads it from their board,
// the staff from the run of the event; «view as» shows the break it was asked for.
export function useBreakUntil(eventID: string, who: Who): string | null {
    const {board, run, preview} = useRunPosition(eventID, who);
    if (preview.active) return null;
    if (!who.started) return null;
    if (who.participant) return board.data && !board.data.CurrentStage ? board.data.NextOpensAt : null;
    const parts = run.data?.Parts ?? [];
    if (parts.some(part => part.Phase === "open")) return null;
    if (!parts.some(part => part.Phase === "closed")) return null;
    return parts.find(part => part.Phase === "upcoming" || part.Phase === "countdown")?.StartAt ?? null;
}

// The part that runs now and when it closes: its number only in an event of several parts. Null outside every part,
// or when the part has no closing time of its own to count to.
export function useRunningPart(eventID: string, who: Who): {end: string; number: number | null; name?: string} | null {
    const {board, run, preview} = useRunPosition(eventID, who);
    if (preview.active || !who.started) return null;
    if (who.participant) {
        const current = board.data?.CurrentStage;
        if (!current?.EndsAt) return null;
        const place = board.data!.Stages.findIndex(stage => stage.ID === current.ID);
        return {end: current.EndsAt, name: current.Name, number: place > 0 || !current.Last ? Math.max(place, 0) + 1 : null};
    }
    const parts = (run.data?.Parts ?? []).filter(part => part.PartID);
    const place = parts.findIndex(part => part.Phase === "open");
    const end = parts[place]?.EndAt;
    return end ? {end, name: parts[place].Name, number: parts.length > 1 ? place + 1 : null} : null;
}

type Who = {participant: boolean; staff: boolean; started: boolean};

function useRunPosition(eventID: string, {participant, staff, started}: Who) {
    const queryClient = useQueryClient();
    const preview = useParticipantPreview(eventID);
    const gate = useTasksGate(eventID);
    const board = useQuery({
        queryKey: ["event-own-challenges", eventID], queryFn: async () => reconcileBoard(queryClient, "participant", eventID, await getOwnBoard(eventID)),
        enabled: participant && started && !preview.active && gate.open, staleTime: 60_000, retry: false, refetchOnWindowFocus: false,
    });
    const run = useQuery({
        queryKey: ["event-run-break", eventID], queryFn: () => getRunState(eventID),
        enabled: staff && !participant && started && !preview.active, staleTime: 60_000, retry: false, refetchOnWindowFocus: false,
    });
    return {board, run, preview};
}
