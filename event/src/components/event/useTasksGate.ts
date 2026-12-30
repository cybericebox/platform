"use client";

import type {BoardBlocking} from "@/api/participantChallenges";
import {useDemoTasksGate} from "./demoGates";
import {useParticipantContext} from "./ParticipantShell";
import {useParticipantPreview} from "./ParticipantPreview";

// What keeps the tasks closed for this person, known before anything of the tasks is asked or drawn: from their own
// participation, which the frame already has (the demonstration: from the pages of the event). Every request for the
// board, the tasks, their solves or stands waits for `open`.
export function useTasksGate(eventID: string | undefined): {pending: boolean; items: BoardBlocking[]; closed: boolean; open: boolean} {
    const info = useParticipantContext()?.participantInfo;
    const preview = useParticipantPreview(eventID);
    const demo = useDemoTasksGate(eventID ?? "");
    const items = preview.active ? demo.items : info?.Blocking ?? [];
    const pending = preview.active && demo.pending;
    return {pending, items, closed: items.length > 0, open: !pending && items.length === 0};
}
