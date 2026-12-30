"use client";

import {useQueryClient} from "@tanstack/react-query";
import {useSignal} from "./signals";
import {ParticipationStatusEnum} from "@/types/event";

// With the signals open the pages of a participant are read when something says so, and once in a long while to be safe.
export const safetyPollMs = 300_000;

// What each signal of a participant makes stale.
const stale = {
    board: ["event-own-challenges"],
    team: ["event-own-challenges", "event-own-team", "event-participation", "event-participation-stats", "event-own-stand"],
    results: ["event-own-challenges", "event-participation-stats", "event-participant-info"],
};

// Reads again what the signals of an approved participant name; mounted once, over every page.
export function useParticipantSignals(eventID: string | undefined, approved: boolean): void {
    const queryClient = useQueryClient();
    const reread = (name: keyof typeof stale) => () => stale[name].forEach(key => void queryClient.invalidateQueries({queryKey: [key, eventID]}));
    useSignal(eventID, "board", approved, reread("board"));
    useSignal(eventID, "team", approved, reread("team"));
    useSignal(eventID, "results", approved, reread("results"));
}

// An application under review is decided while the page is open: read where the person stands when told. True while
// the stream watches it.
export function useApplicationSignal(eventID: string | undefined, known?: boolean): boolean {
    const queryClient = useQueryClient();
    // Without a word from the caller: what was last read says whether an application waits.
    const waiting = known ?? queryClient.getQueryData(["event-join-status", eventID]) === ParticipationStatusEnum.PendingParticipationStatus;
    return useSignal(eventID, "me", waiting, () => ["event-join-status", "event-participation"].forEach(key => void queryClient.invalidateQueries({queryKey: [key, eventID]})));
}

// Whether the stream watches all a participant's pages show: then they need not ask by their clocks.
export function useParticipantLive(eventID: string | undefined, enabled: boolean): boolean {
    const board = useSignal(eventID, "board", enabled);
    const team = useSignal(eventID, "team", enabled);
    const results = useSignal(eventID, "results", enabled);
    return board && team && results;
}
