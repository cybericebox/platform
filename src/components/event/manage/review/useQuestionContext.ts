"use client";

import {useQuery} from "@tanstack/react-query";
import {getEventBoardChallenges, getEventExerciseAttachments} from "@/api/manageChallenges";

// What was asked: the text of the question and the name of the big task it belongs to, from the event's task lists
// (the server may send the big task's name with the answer; this stands in until then).
export function useQuestionContext(eventID: string, exerciseID: string, challengeID: string) {
    const exercises = useQuery({queryKey: ["event-review-exercises", eventID], queryFn: () => getEventExerciseAttachments(eventID), staleTime: 5 * 60_000, retry: false, refetchOnWindowFocus: false});
    const challenges = useQuery({queryKey: ["event-review-questions", eventID, exerciseID], queryFn: () => getEventBoardChallenges(eventID, exerciseID), staleTime: 5 * 60_000, retry: false, refetchOnWindowFocus: false});
    return {
        exerciseName: exercises.data?.find(item => item.ID === exerciseID)?.ExerciseName ?? "",
        description: challenges.data?.find(item => item.ID === challengeID)?.Snapshot.description ?? null,
    };
}
