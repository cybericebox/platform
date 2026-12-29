import {useQuery, useQueryClient} from "@tanstack/react-query";
import {reconcileBoard} from "../challenges/labLifecycleCache";
import {getOwnBoard, type BoardBlocking} from "@/api/participantChallenges";
import type {ParticipationSolve} from "@/api/participationStats";
import {isDone, isTheory, noPoints} from "../challenges/challengeBoardModel";
import {useTasksGate} from "../useTasksGate";
import {useParticipantPreview} from "../ParticipantPreview";
import {getPreviewBoard, previewBoardKey} from "@/api/participantPreview";

export type OwnProgress = {solved: number; total: number; points: boolean; blocking: BoardBlocking[]; done: DoneTask[]};
export type DoneTask = {id: string; name: string; module: string; at: string; by: string};

// The results list only the solves of tasks answered by a flag; the count beside the name takes every done task. The
// others (a choice, a text, a matching) are added from the board, so that both speak of the same tasks.
export function withDone(solves: readonly ParticipationSolve[], done: readonly DoneTask[]): ParticipationSolve[] {
    const listed = new Set(solves.map(item => item.EventChallengeID));
    return [...solves, ...done.filter(task => !listed.has(task.id)).map(task => ({EventChallengeID: task.id, ChallengeName: task.name, Category: task.module, Points: 0, SolvedAt: task.at, SolvedByUserID: null, SolvedByName: task.by, FirstBlood: false}))];
}

// How far the person (or their team) is through the tasks shown to them, and whether those tasks give points at all.
// Null until known: nothing is claimed about an event whose board cannot be read.
export function useOwnProgress(eventID: string, enabled: boolean): OwnProgress | null {
    const gate = useTasksGate(eventID);
    const client = useQueryClient();
    // The same read as the board and the clock of the frame: asked once for all of them. The demonstration counts its own board.
    const simulation = useParticipantPreview(eventID);
    const own = useQuery({queryKey: ["event-own-challenges", eventID], queryFn: async () => reconcileBoard(client, "participant", eventID, await getOwnBoard(eventID)), enabled: !simulation.active && enabled && gate.open, retry: false, refetchOnWindowFocus: false});
    const demo = useQuery({queryKey: previewBoardKey(eventID), queryFn: () => getPreviewBoard(eventID), enabled: simulation.active && enabled && gate.open, retry: false, refetchOnWindowFocus: false});
    const board = simulation.active ? demo : own;
    if (!board.data) return null;
    const tasks = board.data.Challenges.filter(item => !isTheory(item));
    return {solved: tasks.filter(isDone).length, total: tasks.length, points: !noPoints(board.data.Challenges), blocking: board.data.Blocking ?? [],
        done: tasks.filter(isDone).map(item => ({id: item.EventChallengeID, name: item.Snapshot.name, module: item.ModuleName, at: item.SolvedAt ?? item.LastAnswer?.At ?? "", by: item.LastAnswer?.Correct ? item.LastAnswer.ByName : ""})).filter(item => item.at)};
}
