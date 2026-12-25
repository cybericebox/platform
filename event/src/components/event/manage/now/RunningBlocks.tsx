"use client";

import { useT } from "@/i18n/useT"
import {useState, type ReactNode} from "react";
import Link from "next/link";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getEventExerciseAttachments, openEventExercise, type EventExerciseAttachment} from "@/api/manageChallenges";
import {ManageApiError} from "@/api/manage";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {recreateStand} from "@/api/manageLabs";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import { tPlural } from "@/i18n/t";
import {pulseKey, useRunPulse} from "./useRunPulse";
import {useWaitingReports} from "../review/useWaitingReports";
import type {Report} from "@/api/manageFairplay";

const SHOWN = 5;
export const STUCK_MINUTES = 30;

function Block({title, count, action, children}: {title: string; count: number; action?: ReactNode; children?: ReactNode}) {
    return <section className="event-manage-section event-now__block"><div className="event-manage-section__head event-now__blockhead"><h2>{title}</h2><span className="ib-counter ib-counter--quiet">{count}</span>{action && <span className="event-now__blockaction">{action}</span>}</div>{children}</section>;
}
const Row = ({title, detail, action}: {title: string; detail?: string; action?: ReactNode}) => <div className="event-now__row"><div><b>{title}</b>{detail && <small>{detail}</small>}</div>{action}</div>;

// Appeals and problem reports of the teams that nobody answered yet: only when somebody waits.
export function ReportsBlock({reports}: {reports: Report[]}) {
    const t = useT()
    if (!reports.length) return null;
    return <Block title={t("manage.now.block.reports")} count={reports.length} action={<Link className="ib-btn ib-btn--sm" href="/manage/fairplay">{t("manage.now.check")}</Link>}>
        {reports.slice(0, SHOWN).map(report => <Row key={report.ID} title={report.TeamName} detail={t(`manage.fairplay.kind.${report.Kind}`)} />)}
    </Block>;
}

// What the organizer acts on while the event runs, from the one pulse read. Every block shows only when it has something, with its one action.
// `runs`: does the part of a task (null: the event) run now; the button works only then.
export function RunningBlocks({eventID, onAnnounce, runs = () => true}: {eventID: string; onAnnounce: (text: string) => void; runs?: (stageID: string | null) => boolean}) {
    const t = useT()
    const queryClient = useQueryClient();
    const [rebuilding, setRebuilding] = useState<string | null>(null);
    const pulse = useRunPulse(eventID).data;
    const reports = useWaitingReports(eventID);
    const attachmentsKey = ["event-now-button-tasks", eventID];
    const attachments = useQuery({queryKey: attachmentsKey, queryFn: () => getEventExerciseAttachments(eventID), retry: false, refetchInterval: 15000, refetchOnWindowFocus: false}).data;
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
    const same = pulse?.AnswersAllowed ? pulse.SameWrongAnswers : [];
    const stuck = pulse?.Stuck ?? [];
    const unopened = pulse?.Unopened ?? [];
    // Answers that wait for a decision: only when somebody waits (never a zero); each row leads to its own form.
    const checks = pulse?.WaitingChecks && pulse.WaitingChecks.Count > 0 ? pulse.WaitingChecks : null;
    const checkForms = checks?.Forms ?? [];

    async function rebuild(teamID: string) {
        if (rebuilding) return;
        setRebuilding(teamID);
        try { await recreateStand(eventID, teamID); await queryClient.invalidateQueries({queryKey: pulseKey(eventID)}); }
        catch (failure) { toastFailure(failure, t("manage.now.rebuildFailed")); }
        finally { setRebuilding(null); }
    }
    async function press(item: EventExerciseAttachment) {
        if (pressBusy) return;
        setPressBusy(true); setPressError("");
        try {
            const done = await openEventExercise(eventID, item.ID);
            queryClient.setQueryData<EventExerciseAttachment[]>(attachmentsKey, list => list?.map(entry => entry.ID === item.ID ? {...entry, OpenedAt: done.OpenedAt ?? new Date().toISOString()} : entry));
            void queryClient.invalidateQueries({queryKey: ["event-exercise-attachments", eventID]});
            setPressing(null);
        } catch (failure) {
            const code = failure instanceof ManageApiError ? failure.code : undefined;
            setPressError(t(code === 71819 ? "manage.now.button.notRunning" : "manage.now.button.failed"));
            if (code === 71818) void queryClient.invalidateQueries({queryKey: attachmentsKey});
        } finally { setPressBusy(false); }
    }
    if (!failed.length && !unopened.length && !stuck.length && !same.length && !waiting.length && !checks && !reports.length) return null;
    return <div className="event-now__blocks">
        <ReportsBlock reports={reports} />
        {waiting.length > 0 && <Block title={t("manage.now.block.button")} count={waiting.length}>
            {waiting.map(item => <Row key={item.ID} title={item.ExerciseName} action={<EventButton className="ib-btn ib-btn--sm ib-btn--primary" onClick={() => {setPressError(""); setPressing(item);}}>{t("manage.now.button.open")}</EventButton>} />)}
        </Block>}
        <ConfirmDialog open={!!pressing} onCancel={() => setPressing(null)} title={t("manage.now.button.title", {name: pressing?.ExerciseName ?? ""})} description={t("manage.now.button.body")} confirmLabel={t("manage.now.button.open")} busyLabel={t("common.busy.opening")} busy={pressBusy} error={pressError || undefined} onConfirm={() => pressing && void press(pressing)} />
        {checks && <Block title={t("manage.now.block.checks")} count={checks.Count}>
            {checkForms.slice(0, SHOWN).map(form => <Row key={form.FormID} title={form.Title} action={<span className="event-now__rowaction"><span className="ib-counter ib-counter--quiet">{form.Count}</span><Link className="ib-btn ib-btn--sm" href={`/manage/surveys?form=${form.FormID}&tab=answers&state=submitted`}>{t("manage.now.check")}</Link></span>} />)}
            {checkForms.length > SHOWN && <p className="event-now__more"><Link href="/manage/surveys">{t("manage.now.more", {count: checkForms.length - SHOWN})}</Link></p>}
        </Block>}
        {failed.length > 0 && <Block title={t("manage.now.block.stands")} count={failedCount}>
            {failed.slice(0, SHOWN).map(([teamID, stand]) => <Row key={teamID} title={stand.team} detail={[...stand.tasks, ...stand.reasons].join(" · ")} action={<EventButton className="ib-btn ib-btn--sm" disabled={!!rebuilding} busy={rebuilding === teamID} busyLabel={t("common.busy.creating")} onClick={() => void rebuild(teamID)}>{t("manage.now.rebuild")}</EventButton>} />)}
        </Block>}
        {same.length > 0 && <Block title={t("manage.now.block.same")} count={same.length}>
            {same.map(item => <Row key={item.ChallengeID + item.Answer} title={item.Name} detail={`${item.Answer} · ${tPlural("manage.now.teamsCount", item.Teams)}`}
                action={<Link className="ib-btn ib-btn--sm" href={`/manage/submissions?challengeId=${encodeURIComponent(item.ChallengeID)}`}>{t("manage.now.check")}</Link>} />)}
        </Block>}
        {stuck.length > 0 && <Block title={t("manage.now.block.stuck", {minutes: STUCK_MINUTES})} count={pulse?.StuckTotal ?? stuck.length} action={<Link className="ib-btn ib-btn--sm" href="/manage/analytics">{t("manage.now.all")}</Link>}>
            {stuck.map(team => <Row key={team.TeamID} title={team.Name} detail={team.WrongAttempts > 0 ? t("manage.now.stuckWrong", {minutes: team.MinutesWithoutSolve, wrong: team.WrongAttempts}) : t("manage.now.stuck", {minutes: team.MinutesWithoutSolve})} />)}
        </Block>}
        {unopened.length > 0 && <Block title={t("manage.now.block.unopened")} count={unopened.length} action={<button type="button" className="ib-btn ib-btn--sm" onClick={() => onAnnounce(t("manage.now.unopenedText", {names: unopened.slice(0, SHOWN).map(task => `«${task.Name}»`).join(", ")}))}>{t("manage.now.announce")}</button>}>
            {unopened.slice(0, SHOWN).map(task => <Row key={task.ChallengeID} title={task.Name} detail={t("manage.now.openFor", {minutes: task.OpenedForMinutes})} />)}
        </Block>}
    </div>;
}
