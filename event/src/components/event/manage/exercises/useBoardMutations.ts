"use client";

import {savedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {useQueryClient} from "@tanstack/react-query";
import {toastFailure} from "@/components/ui/toastApiError";
import {setModulesShowing, updateEventBoardChallenge, type EventBoardChallenge, type EventExerciseAttachment} from "@/api/manageChallenges";
import {attachmentActionError} from "./attachmentModel";
import type {BoardSet} from "./challengeOrder";
import type {Showing} from "./showingModel";
import {hintsSwitchKey, moduleShowingKey} from "./taskFlagKeys";
import {exerciseListKey} from "./useBoardSets";

// Saves of one event run one after another, whichever component started them.
const queues = new Map<string, Promise<void>>();
const waiting = new Map<string, number>();

const boardsKey = (eventID: string) => ["event-exercise-boards", eventID];

// Instant board controls (a task's hints switch, its attempt limit): the board
// cache changes before the server answers, nothing is disabled or reloaded, the
// server answer is applied only when it differs and no newer save waits, and a
// failure refetches the board and shows a toast.
export function useBoardMutations(eventID: string) {
    const t = useT()
    const queryClient = useQueryClient();

    function patchSets(change: (set: BoardSet) => BoardSet) {
        queryClient.setQueriesData<BoardSet[]>({queryKey: boardsKey(eventID)}, current => current?.map(change));
    }

    function enqueue(work: () => Promise<void>, fallback: string) {
        waiting.set(eventID, (waiting.get(eventID) ?? 0) + 1);
        const run = (queues.get(eventID) ?? Promise.resolve()).then(async () => {
            try {
                await work();
                waiting.set(eventID, (waiting.get(eventID) ?? 1) - 1);
            } catch (error) {
                waiting.set(eventID, (waiting.get(eventID) ?? 1) - 1);
                if (!waiting.get(eventID)) await queryClient.invalidateQueries({queryKey: boardsKey(eventID)});
                toastFailure(error, attachmentActionError(error, fallback));
            }
        });
        queues.set(eventID, run);
    }

    // The "show" setting of one or several modules, saved from its dialog: the answer is awaited there (its own button is
    // busy), then the shown sets and the warnings follow without a reload of the page.
    async function saveShowing(ids: string[], showing: Showing) {
        await setModulesShowing(eventID, ids, showing);
        savedToast(t, "saved.moduleShowing");
        const patch = <T extends {ID: string}>(item: T): T => ids.includes(item.ID) ? {...item, ...showing} : item;
        patchSets(set => ({...set, attachment: patch(set.attachment)}));
        queryClient.setQueryData<EventExerciseAttachment[]>(exerciseListKey(eventID), current => current?.map(patch));
        void queryClient.invalidateQueries({queryKey: moduleShowingKey(eventID)});
    }

    // One task's PUT: the board cache already shows the change; the PUT carries the task's current board fields
    // (null clears the attempt override), and the answer is applied only when no newer save waits and it differs.
    function saveChallenge(attachmentID: string, challengeID: string, patch: Partial<EventBoardChallenge>, fallback: string) {
        const find = () => queryClient.getQueriesData<BoardSet[]>({queryKey: boardsKey(eventID)})
            .flatMap(([, sets]) => sets ?? []).find(set => set.attachment.ID === attachmentID)?.challenges.find(challenge => challenge.ID === challengeID);
        patchSets(set => set.attachment.ID === attachmentID ? {...set, challenges: set.challenges.map(challenge => challenge.ID === challengeID ? {...challenge, ...patch} : challenge)} : set);
        enqueue(async () => {
            const current = find();
            if (!current) return;
            const saved = await updateEventBoardChallenge(eventID, attachmentID, challengeID, {Points: current.Points, HintsEnabled: current.HintsEnabled, MaxFlagAttempts: current.MaxFlagAttempts});
            savedToast(t, "MaxFlagAttempts" in patch ? "saved.attempts" : "saved.taskHints");
            void queryClient.invalidateQueries({queryKey: hintsSwitchKey(eventID)});
            const shown = find();
            // Apply the answer only when no newer save waits and it differs from what is shown.
            if ((waiting.get(eventID) ?? 0) <= 1 && shown && JSON.stringify(saved) !== JSON.stringify(shown as EventBoardChallenge)) {
                patchSets(set => set.attachment.ID === attachmentID ? {...set, challenges: set.challenges.map(challenge => challenge.ID === challengeID ? saved : challenge)} : set);
            }
        }, fallback);
    }

    const setHintsEnabled = (attachmentID: string, challengeID: string, enabled: boolean) =>
        saveChallenge(attachmentID, challengeID, {HintsEnabled: enabled}, t("manage.exercises.challenge.saveFailed"));
    const setMaxFlagAttempts = (attachmentID: string, challengeID: string, limit: number | null) =>
        saveChallenge(attachmentID, challengeID, {MaxFlagAttempts: limit}, t("manage.exercises.challenge.saveFailed"));

    return {saveShowing, setHintsEnabled, setMaxFlagAttempts};
}
