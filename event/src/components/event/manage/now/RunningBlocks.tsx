"use client";

import toast from "react-hot-toast";
import {safetyPollMs} from "@/utils/participantSignals";
import { useT } from "@/i18n/useT"
import {useContext, useState} from "react";
import {ManagerContext} from "../managerContext";
import {tPlural} from "@/i18n/t";
import {Issue} from "./Issue";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getEventExerciseAttachments, openEventExercise, type EventExerciseAttachment} from "@/api/manageChallenges";
import {ManageApiError} from "@/api/manage";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {recreateStand} from "@/api/manageLabs";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {pulseKey, useRunPulse} from "./useRunPulse";
import {useWaitingReports, type WaitingReports} from "../review/useWaitingReports";

const SHOWN = 5;
export const STUCK_MINUTES = 30;
const STUCK_SHOWN = 3;

const names = (list: string[], total = list.length) => list.slice(0, STUCK_SHOWN).join(", ") + (total > STUCK_SHOWN ? "…" : "");

// Appeals and problem reports of the teams that nobody answered yet: only when somebody waits.
export function ReportsIssue({reports: {items, total}}: {reports: WaitingReports}) {
    const t = useT()
    if (!total) return null;
    const first = items[0];
    return <Issue href="/manage/fairplay/reports" title={tPlural("manage.now.issue.reports", total)} detail={first && `${first.TeamName} · ${t(`manage.fairplay.kind.${first.Kind}`)}`} />;
}

// What the organizer acts on while the event runs, from the one pulse read. Every block shows only when it has something, with its one action.
// `runs`: does the part of a task (null: the event) run now; the button works only then.
// Rows of «Потребує уваги»: they stand in the card of the page beside the rest.
export function RunningBlocks({eventID, runs = () => true}: {eventID: string; runs?: (stageID: string | null) => boolean}) {
    const t = useT()
    const minutesText = (minutes: number) => minutes >= 1440 ? tPlural("countdown.days", Math.floor(minutes / 1440)) : minutes < 60 ? t("manage.now.idle.minutes", {m: minutes}) : t("manage.now.idle.hours", {h: Math.floor(minutes / 60), m: minutes % 60});
    const queryClient = useQueryClient();
    // A big task opened by the button comes with the stream of the run.
    const runLive = !!useContext(ManagerContext)?.runLive;
    const [rebuilding, setRebuilding] = useState<string | null>(null);
    const pulse = useRunPulse(eventID).data;
    const reports = useWaitingReports(eventID);
    // The same read as the cards and notices of the page.
    const attachmentsKey = ["event-exercise-attachments", eventID];
    const attachments = useQuery({queryKey: attachmentsKey, queryFn: () => getEventExerciseAttachments(eventID), retry: false, refetchInterval: runLive ? safetyPollMs : 15_000, refetchOnWindowFocus: false}).data;
    const [pressing, setPressing] = useState<EventExerciseAttachment | null>(null);
    const [pressBusy, setPressBusy] = useState(false);
    const [pressError, setPressError] = useState("");
    // Big tasks that wait for the button and whose part runs now.
    const waiting = (attachments ?? []).filter(item => item.Status === 0 && !item.SupersededAt && !item.DetachedAt && item.OpenMode === 2 && !item.OpenedAt && runs(item.StageID));

    // One row per team: its tasks and the reason (every lab of the team that fell).
    const stands = new Map<string, {team: string; tasks: string[]; reasons: string[]}>();
    for (const lab of pulse?.FailedStands ?? []) {
        const row = stands.get(lab.TeamID) ?? {team: lab.TeamName, tasks: [], reasons: []};
        if (lab.ChallengeName && !row.tasks.includes(lab.ChallengeName)) row.tasks.push(lab.ChallengeName);
        const reason = t(`manage.now.reason.${lab.ReasonCode}`) + (lab.Device ? ` (${lab.Device})` : "");
        if (!row.reasons.includes(reason)) row.reasons.push(reason);
        stands.set(lab.TeamID, row);
    }
    const failed = [...stands.entries()];
    const failedCount = Math.max(pulse?.FailedStandsTotal ?? 0, failed.length);
    const stuck = pulse?.Stuck ?? [];
    const unopened = pulse?.Unopened ?? [];
    // Answers that wait for a decision: only when somebody waits (never a zero); each row leads to its own form.
    const checks = pulse?.WaitingChecks && pulse.WaitingChecks.Count > 0 ? pulse.WaitingChecks : null;
    const checkForms = checks?.Forms ?? [];

    async function rebuild(teamID: string) {
        if (rebuilding) return;
        setRebuilding(teamID);
        try { await recreateStand(eventID, teamID); toast.success(t("manage.labs.recreate.started")); await queryClient.invalidateQueries({queryKey: pulseKey(eventID)}); }
        catch (failure) { toastFailure(failure, t("manage.now.rebuildFailed")); }
        finally { setRebuilding(null); }
    }
    async function press(item: EventExerciseAttachment) {
        if (pressBusy) return;
        setPressBusy(true); setPressError("");
        try {
            const done = await openEventExercise(eventID, item.ID);
            toast.success(t("manage.now.moduleOpened"));
            queryClient.setQueryData<EventExerciseAttachment[]>(attachmentsKey, list => list?.map(entry => entry.ID === item.ID ? {...entry, OpenedAt: done.OpenedAt ?? new Date().toISOString()} : entry));
            setPressing(null);
        } catch (failure) {
            const code = failure instanceof ManageApiError ? failure.code : undefined;
            setPressError(t(code === 71819 ? "manage.now.button.notRunning" : "manage.now.button.failed"));
            if (code === 71818) void queryClient.invalidateQueries({queryKey: attachmentsKey});
        } finally { setPressBusy(false); }
    }
    const quiet = stuck.length ? Math.max(pulse?.StuckTotal ?? 0, stuck.length) : 0;
    return <>
        {waiting.map(item => <Issue key={item.ID} title={t("manage.now.issue.button", {name: item.ExerciseName})} detail={t("manage.now.block.button")}
            control={<EventButton className="ib-btn ib-btn--sm ib-btn--primary" onClick={() => {setPressError(""); setPressing(item);}}>{t("manage.now.button.open")}</EventButton>} />)}
        <ConfirmDialog open={!!pressing} onCancel={() => setPressing(null)} title={t("manage.now.button.title")} subject={pressing?.ExerciseName} description={t("manage.now.button.body")} confirmLabel={t("manage.now.button.open")} busyLabel={t("common.busy.opening")} busy={pressBusy} error={pressError || undefined} onConfirm={() => pressing && void press(pressing)} />
        {failed.slice(0, SHOWN).map(([teamID, stand]) => <Issue key={teamID} title={t("manage.now.issue.stand", {team: stand.team})} detail={[...stand.tasks, ...stand.reasons].join(" · ")}
            control={<EventButton className="ib-btn ib-btn--sm" disabled={!!rebuilding} busy={rebuilding === teamID} busyLabel={t("common.busy.creating")} onClick={() => void rebuild(teamID)}>{t("manage.now.rebuild")}</EventButton>} />)}
        {failedCount > SHOWN && <Issue href="/manage/stands" title={t("manage.now.more", {count: failedCount - SHOWN})} />}
        <ReportsIssue reports={reports} />
        {checks && checkForms.slice(0, SHOWN).map(form => <Issue key={form.FormID} href={`/manage/forms?form=${form.FormID}&tab=answers&state=submitted`} title={tPlural("manage.now.issue.checks", form.Count)} detail={form.Title} />)}
        {checks && checkForms.length > SHOWN && <Issue href="/manage/forms" title={t("manage.now.more", {count: checkForms.length - SHOWN})} />}
        {quiet > 0 && <Issue href={quiet === 1 ? `/manage/participants?team=${encodeURIComponent(stuck[0].TeamID)}` : "/manage/results/analytics/teams"}
            title={tPlural("manage.now.issue.stuck", quiet, {minutes: STUCK_MINUTES})} detail={names(stuck.map(team => `${team.Name} (${minutesText(team.MinutesWithoutSolve)})`), quiet)} />}
        {unopened.length > 0 && <Issue href="/manage/results/analytics/tasks" title={tPlural("manage.now.issue.unopened", unopened.length)} detail={names(unopened.map(task => task.Name))} />}
    </>;
}
