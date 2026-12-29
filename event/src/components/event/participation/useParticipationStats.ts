"use client";

import {useTasksGate} from "../useTasksGate";
import {useT} from "@/i18n/useT";
import {useQuery} from "@tanstack/react-query";
import {getParticipationStats, ParticipationStatsError} from "@/api/participationStats";
import type {ChartState} from "@/components/event/manage/analytics/analyticsModel";
import {isEmptyStats} from "./participationStatsModel";
import {useParticipantPreview} from "../ParticipantPreview";
import {getPreviewBoard, previewBoardKey} from "@/api/participantPreview";
import {previewProgress} from "./previewProgress";
import {useParticipantLive} from "@/utils/participantSignals";

const POLL_MS = 30_000;
const QUIET_POLL_MS = 300_000;

// The caller's own results: one query shared by both tabs. The organizers' preview
// (`preview`) reads the real moderators team instead; `unavailable` means the event
// has no owner to lead it (409), so there is nothing to show. `notMember` (403) is staff outside the moderators team.
// `quiet`: the event does not run, so the results do not move (a start and a finish invalidate them).
export function useParticipationStats(eventID: string | undefined, {preview, enabled, quiet = false}: {preview: boolean; enabled: boolean; quiet?: boolean}) {
    const t = useT();
    const simulation = useParticipantPreview(eventID);
    const gate = useTasksGate(eventID);
    const board = useQuery({queryKey: previewBoardKey(eventID), queryFn: () => getPreviewBoard(eventID!), enabled: simulation.active && gate.open && !!eventID && enabled, retry: false, refetchOnWindowFocus: false, refetchInterval: POLL_MS});
    const signalled = useParticipantLive(eventID, !preview && !simulation.active && enabled);
    const query = useQuery({
        queryKey: ["event-participation-stats", eventID, preview ? "moderators" : "own"], queryFn: () => getParticipationStats(eventID!, preview ? "moderators" : undefined),
        enabled: !simulation.active && gate.open && !!eventID && enabled, retry: false, refetchOnWindowFocus: false, refetchInterval: quiet || signalled ? QUIET_POLL_MS : POLL_MS,
    });
    const tasks = simulation.active && gate.closed ? [] : board.data?.Challenges;
    const stats = simulation.active ? tasks && previewProgress(tasks, {
        userID: simulation.state!.userID, name: t("participantPreview.member", {number: 1}),
        teamID: simulation.state?.team?.ID, teamName: simulation.state?.team?.Name,
    }) : query.data;
    const selected = simulation.active ? board : query;
    // While the tasks are closed the own solves are not asked for: there is nothing to show yet, not something to wait for.
    const state: ChartState = stats ? (isEmptyStats(stats) ? "empty" : "ready") : !simulation.active && gate.closed ? "empty" : selected.isError ? "error" : "loading";
    const unavailable = !simulation.active && preview && query.error instanceof ParticipationStatsError && query.error.status === 409;
    // 403: read-only platform staff are not in the moderators team, so there is nothing to preview.
    const notMember = !simulation.active && preview && query.error instanceof ParticipationStatsError && query.error.status === 403;
    return {stats, state, error: selected.error, unavailable, notMember, retry: () => void selected.refetch()};
}
