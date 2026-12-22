"use client";

import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import {getEventBoardChallenges, getEventChallengeGroups, getEventExerciseAttachments} from "@/api/manageChallenges";
import type {BoardSet} from "./challengeOrder";
import {hintsSwitchKey, moduleShowingKey} from "./taskFlagKeys";

// The event's attachments list (with each set's flag-repeat warning).
export const exerciseListKey = (eventID: string) => ["event-exercise-attachments", eventID];

// The event's sets (active attachments with their board challenges) and groups,
// shared by “Groups and order” and “Task”.
export function useBoardSets(eventID: string, {enabled = true}: {enabled?: boolean} = {}) {
    const queryClient = useQueryClient();
    // One cheap list: a return to the tab re-reads it, so the flag warnings follow teams that joined meanwhile.
    const attachments = useQuery({queryKey: exerciseListKey(eventID), queryFn: () => getEventExerciseAttachments(eventID), refetchOnWindowFocus: true});
    const groups = useQuery({queryKey: ["event-challenge-groups", eventID], queryFn: () => getEventChallengeGroups(eventID), enabled, refetchOnWindowFocus: false});
    const active = (attachments.data ?? []).filter(item => item.Status === 0);
    const sets = useQuery({
        queryKey: ["event-exercise-boards", eventID, active.map(item => `${item.ID}:${item.Revision}`).join("|")],
        queryFn: async (): Promise<BoardSet[]> => Promise.all(active.map(async attachment => ({
            attachment, challenges: (await getEventBoardChallenges(eventID, attachment.ID)).sort((a, b) => a.Order - b.Order),
        }))),
        enabled: enabled && attachments.isSuccess, refetchOnWindowFocus: false,
        // The key follows the sets' revisions: keep the shown board while the new key loads.
        placeholderData: keepPreviousData,
    });
    const refreshSets = () => queryClient.invalidateQueries({queryKey: ["event-exercise-boards", eventID]});
    const refreshGroups = () => queryClient.invalidateQueries({queryKey: ["event-challenge-groups", eventID]});
    const refreshAll = () => Promise.all([
        queryClient.invalidateQueries({queryKey: ["event-exercise-attachments", eventID]}),
        refreshSets(), refreshGroups(),
        queryClient.invalidateQueries({queryKey: ["event-exercise-catalog", eventID]}),
        queryClient.invalidateQueries({queryKey: moduleShowingKey(eventID)}),
        queryClient.invalidateQueries({queryKey: hintsSwitchKey(eventID)}),
    ]);
    return {
        attachments, groups, sets,
        pending: attachments.isPending || groups.isPending || sets.isPending,
        failed: attachments.isError || groups.isError || sets.isError,
        error: attachments.error ?? groups.error ?? sets.error,
        retry: () => void Promise.all([attachments.refetch(), groups.refetch(), sets.refetch()]),
        refreshSets, refreshGroups, refreshAll,
    };
}
