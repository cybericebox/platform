"use client";

import {useState, type ReactNode} from "react";
import Link from "next/link";
import {useQueryClient} from "@tanstack/react-query";
import {recreateStand} from "@/api/manageLabs";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {t, tPlural} from "@/i18n/t";
import {pulseKey, useRunPulse} from "./useRunPulse";

const SHOWN = 5;
export const STUCK_MINUTES = 30;

function Block({title, count, action, children}: {title: string; count: number; action?: ReactNode; children: ReactNode}) {
    return <section className="event-manage-section event-now__block"><div className="event-manage-section__head event-now__blockhead"><h2>{title}</h2><span className="ib-counter ib-counter--quiet">{count}</span>{action && <span className="event-now__blockaction">{action}</span>}</div>{children}</section>;
}
const Row = ({title, detail, action}: {title: string; detail?: string; action?: ReactNode}) => <div className="event-now__row"><div><b>{title}</b>{detail && <small>{detail}</small>}</div>{action}</div>;

// What the organizer acts on while the event runs, from the one pulse read. Every block shows only when it has something, with its one action.
export function RunningBlocks({eventID, onAnnounce}: {eventID: string; onAnnounce: (text: string) => void}) {
    const queryClient = useQueryClient();
    const [rebuilding, setRebuilding] = useState<string | null>(null);
    const pulse = useRunPulse(eventID).data;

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

    async function rebuild(teamID: string) {
        if (rebuilding) return;
        setRebuilding(teamID);
        try { await recreateStand(eventID, teamID); await queryClient.invalidateQueries({queryKey: pulseKey(eventID)}); }
        catch (failure) { toastFailure(failure, t("manage.now.rebuildFailed")); }
        finally { setRebuilding(null); }
    }
    if (!failed.length && !unopened.length && !stuck.length && !same.length) return null;
    return <div className="event-now__blocks">
        {failed.length > 0 && <Block title={t("manage.now.block.stands")} count={failedCount}>
            {failed.slice(0, SHOWN).map(([teamID, stand]) => <Row key={teamID} title={stand.team} detail={[...stand.tasks, ...stand.reasons].join(" · ")} action={<EventButton className="ib-btn ib-btn--sm" disabled={!!rebuilding} busy={rebuilding === teamID} busyLabel={t("common.busy.creating")} onClick={() => void rebuild(teamID)}>{t("manage.now.rebuild")}</EventButton>} />)}
        </Block>}
        {same.length > 0 && <Block title={t("manage.now.block.same")} count={same.length} action={<Link className="ib-btn ib-btn--sm" href="/manage/submissions">{t("manage.now.check")}</Link>}>
            {same.map(item => <Row key={item.ChallengeID + item.Answer} title={item.Name} detail={`${item.Answer} · ${tPlural("manage.now.teamsCount", item.Teams)}`} />)}
        </Block>}
        {stuck.length > 0 && <Block title={t("manage.now.block.stuck", {minutes: STUCK_MINUTES})} count={pulse?.StuckTotal ?? stuck.length} action={<Link className="ib-btn ib-btn--sm" href="/manage/analytics/progress">{t("manage.now.all")}</Link>}>
            {stuck.map(team => <Row key={team.TeamID} title={team.Name} detail={team.WrongAttempts > 0 ? t("manage.now.stuckWrong", {minutes: team.MinutesWithoutSolve, wrong: team.WrongAttempts}) : t("manage.now.stuck", {minutes: team.MinutesWithoutSolve})} />)}
        </Block>}
        {unopened.length > 0 && <Block title={t("manage.now.block.unopened")} count={unopened.length} action={<button type="button" className="ib-btn ib-btn--sm" onClick={() => onAnnounce(t("manage.now.unopenedText", {names: unopened.slice(0, SHOWN).map(task => `«${task.Name}»`).join(", ")}))}>{t("manage.now.announce")}</button>}>
            {unopened.slice(0, SHOWN).map(task => <Row key={task.ChallengeID} title={task.Name} detail={t("manage.now.openFor", {minutes: task.OpenedForMinutes})} />)}
        </Block>}
    </div>;
}
