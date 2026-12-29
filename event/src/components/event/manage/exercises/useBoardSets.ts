"use client";

import {keepPreviousData, useQuery, useQueryClient, type QueryClient} from "@tanstack/react-query";
import {getEventExerciseAttachments, getEventTaskBoards, type EventExerciseAttachment} from "@/api/manageChallenges";
import type {BoardSet} from "./challengeOrder";
import {hintsSwitchKey, moduleShowingKey} from "./taskFlagKeys";

// The event's attachments list (with each set's flag-repeat warning).
export const exerciseListKey = (eventID: string) => ["event-exercise-attachments", eventID];

const boardsKey = (eventID: string) => ["event-exercise-boards", eventID];
const activeOf = (items: EventExerciseAttachment[] | undefined) => (items ?? []).filter(item => item.Status === 0);
// The boards follow the active sets and their revisions.
const boardsOfKey = (eventID: string, active: EventExerciseAttachment[]) => [...boardsKey(eventID), active.map(item => `${item.ID}:${item.Revision}`).join("|")];

// Sets that left the event: the fresh attachment list with the boards already shown for the rest. The boards of the
// old list are never re-read (they would ask for a removed set), and the rest stays on screen.
export async function dropSets(queryClient: QueryClient, eventID: string, removedIDs: string[]) {
    const removed = new Set(removedIDs);
    let fresh: EventExerciseAttachment[];
    try {
        fresh = await getEventExerciseAttachments(eventID);
    } catch {
        // The sets are removed; only the list could not be read: the query shows that itself.
        await queryClient.invalidateQueries({queryKey: exerciseListKey(eventID)});
        return;
    }
    const active = activeOf(fresh);
    const before = activeOf(queryClient.getQueryData<EventExerciseAttachment[]>(exerciseListKey(eventID)));
    const shown = queryClient.getQueryData<BoardSet[]>(boardsOfKey(eventID, before))
        ?? queryClient.getQueriesData<BoardSet[]>({queryKey: boardsKey(eventID)}).find(([, data]) => data)?.[1] ?? [];
    queryClient.setQueryData(boardsOfKey(eventID, active), shown.filter(set => !removed.has(set.attachment.ID))
        .map(set => ({...set, attachment: active.find(item => item.ID === set.attachment.ID) ?? set.attachment})));
    queryClient.setQueryData(exerciseListKey(eventID), fresh);
    void queryClient.invalidateQueries({queryKey: ["event-exercise-catalog", eventID]});
    void queryClient.invalidateQueries({queryKey: moduleShowingKey(eventID)});
    void queryClient.invalidateQueries({queryKey: hintsSwitchKey(eventID)});
}

// The event's sets (active attachments with their board challenges).
export function useBoardSets(eventID: string, {enabled = true}: {enabled?: boolean} = {}) {
    const queryClient = useQueryClient();
    // One cheap list: a return to the tab re-reads it, so the flag warnings follow teams that joined meanwhile.
    const attachments = useQuery({queryKey: exerciseListKey(eventID), queryFn: () => getEventExerciseAttachments(eventID), refetchOnWindowFocus: true});
    const active = activeOf(attachments.data);
    const sets = useQuery({
        queryKey: boardsOfKey(eventID, active),
        queryFn: async (): Promise<BoardSet[]> => {
            if (!active.length) return [];
            const boards = new Map((await getEventTaskBoards(eventID)).map(board => [board.EventExerciseID, board.Challenges]));
            return active.map(attachment => ({attachment, challenges: [...boards.get(attachment.ID) ?? []].sort((a, b) => a.Order - b.Order)}));
        },
        enabled: enabled && attachments.isSuccess, refetchOnWindowFocus: false,
        // The key follows the sets' revisions: keep the shown board while the new key loads.
        placeholderData: keepPreviousData,
    });
    const refreshSets = () => queryClient.invalidateQueries({queryKey: ["event-exercise-boards", eventID]});
    const refreshAll = () => Promise.all([
        queryClient.invalidateQueries({queryKey: ["event-exercise-attachments", eventID]}),
        refreshSets(),
        queryClient.invalidateQueries({queryKey: ["event-exercise-catalog", eventID]}),
        queryClient.invalidateQueries({queryKey: moduleShowingKey(eventID)}),
        queryClient.invalidateQueries({queryKey: hintsSwitchKey(eventID)}),
    ]);
    return {
        attachments, sets,
        // The boards are not asked for while the list failed: that is the error, not something still to wait for.
        pending: attachments.isPending || !attachments.isError && sets.isPending,
        failed: attachments.isError || sets.isError,
        error: attachments.error ?? sets.error,
        retry: () => void Promise.all([attachments.refetch(), sets.refetch()]),
        refreshSets, refreshAll,
        dropSets: (removedIDs: string[]) => dropSets(queryClient, eventID, removedIDs),
    };
}
