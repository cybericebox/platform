"use client";

import {useState, type ReactNode} from "react";
import Link from "next/link";
import {useQueries, useQuery, useQueryClient} from "@tanstack/react-query";
import {getManageAccess} from "@/api/manage";
import {getManageLabs, recreateStand} from "@/api/manageLabs";
import {getAnalyticsInactive, getAnalyticsTasks, getAnalyticsWrongAnswers} from "@/api/manageAnalyticsTasks";
import {useAnalyticsAccess} from "@/components/event/manage/analytics/useAnalyticsAccess";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {t, tPlural} from "@/i18n/t";

const SHOWN = 5;
const IDLE_MINUTES = 30;
const WRONG_TASKS = 3;
const SAME_WRONG_TEAMS = 3;

function Block({title, count, action, children}: {title: string; count: number; action?: ReactNode; children: ReactNode}) {
    return <section className="event-manage-section event-now__block"><div className="event-manage-section__head event-now__blockhead"><h2>{title}</h2><span className="ib-counter ib-counter--quiet">{count}</span>{action && <span className="event-now__blockaction">{action}</span>}</div>{children}</section>;
}
const Row = ({title, detail, action}: {title: string; detail?: string; action?: ReactNode}) => <div className="event-now__row"><div><b>{title}</b>{detail && <small>{detail}</small>}</div>{action}</div>;

// What the organizer acts on while the event runs. Every block shows only when it has something, with its one action.
export function RunningBlocks({eventID, onAnnounce}: {eventID: string; onAnnounce: (text: string) => void}) {
    const queryClient = useQueryClient();
    const [rebuilding, setRebuilding] = useState<string | null>(null);
    const access = useQuery({queryKey: ["event-management-access", eventID], queryFn: () => getManageAccess(eventID), retry: false, refetchOnWindowFocus: false});
    const analytics = useAnalyticsAccess(eventID, true);
    const sections = analytics.data?.Sections === true;
    const labs = useQuery({queryKey: ["event-management-labs", eventID], queryFn: () => getManageLabs(eventID), enabled: access.data?.InfrastructureAllowed === true, retry: false, refetchInterval: 15000, refetchOnWindowFocus: false});
    const tasks = useQuery({queryKey: ["event-now-tasks", eventID], queryFn: () => getAnalyticsTasks(eventID), enabled: sections, retry: false, refetchInterval: 30000, refetchOnWindowFocus: false});
    const inactive = useQuery({queryKey: ["event-now-inactive", eventID], queryFn: () => getAnalyticsInactive(eventID, IDLE_MINUTES), enabled: sections, retry: false, refetchInterval: 30000, refetchOnWindowFocus: false});
    const hardest = [...(tasks.data?.Tasks ?? [])].filter(task => task.Attempts > task.Correct).sort((a, b) => (b.Attempts - b.Correct) - (a.Attempts - a.Correct)).slice(0, WRONG_TASKS);
    const wrong = useQueries({queries: hardest.map(task => ({queryKey: ["event-now-wrong", eventID, task.ChallengeID], queryFn: () => getAnalyticsWrongAnswers(eventID, task.ChallengeID), retry: false, refetchInterval: 60000, refetchOnWindowFocus: false}))});

    const failed = (labs.data?.Items ?? []).filter(stand => stand.Status === "failed");
    const unopened = (tasks.data?.Tasks ?? []).filter(task => task.TeamsOpened === 0);
    const idle = inactive.data?.Teams ?? [];
    const same = hardest.flatMap((task, index) => (wrong[index]?.data?.Answers ?? []).filter(answer => answer.Teams >= SAME_WRONG_TEAMS).slice(0, 1).map(answer => ({task: task.Name, answer: answer.Answer, teams: answer.Teams})));

    async function rebuild(teamID: string) {
        if (rebuilding) return;
        setRebuilding(teamID);
        try { await recreateStand(eventID, teamID); await queryClient.invalidateQueries({queryKey: ["event-management-labs", eventID]}); }
        catch (failure) { toastFailure(failure, t("manage.now.rebuildFailed")); }
        finally { setRebuilding(null); }
    }
    if (!failed.length && !unopened.length && !idle.length && !same.length) return null;
    return <div className="event-now__blocks">
        {failed.length > 0 && <Block title={t("manage.now.block.stands")} count={failed.length}>
            {failed.slice(0, SHOWN).map(stand => <Row key={stand.TeamID} title={stand.TeamName} detail={[...new Set(stand.Labs.filter(lab => lab.Status === "failed").map(lab => lab.ChallengeName).filter(Boolean))].join(", ") + (stand.Reason ? `${stand.Labs.length ? " · " : ""}${stand.Reason}` : "") || undefined} action={<EventButton className="ib-btn ib-btn--sm" disabled={!!rebuilding} busy={rebuilding === stand.TeamID} busyLabel={t("common.busy.creating")} onClick={() => void rebuild(stand.TeamID)}>{t("manage.now.rebuild")}</EventButton>} />)}
        </Block>}
        {same.length > 0 && <Block title={t("manage.now.block.same")} count={same.length} action={<Link className="ib-btn ib-btn--sm" href="/manage/submissions">{t("manage.now.check")}</Link>}>
            {same.map(item => <Row key={item.task + item.answer} title={item.task} detail={`${item.answer} · ${tPlural("manage.now.teamsCount", item.teams)}`} />)}
        </Block>}
        {idle.length > 0 && <Block title={t("manage.now.block.idle", {minutes: IDLE_MINUTES})} count={idle.length} action={<Link className="ib-btn ib-btn--sm" href="/manage/analytics/progress">{t("manage.now.all")}</Link>}>
            {idle.slice(0, SHOWN).map(team => <Row key={team.TeamID} title={team.Name} detail={t("manage.now.idle", {minutes: team.IdleMinutes})} />)}
        </Block>}
        {unopened.length > 0 && <Block title={t("manage.now.block.unopened")} count={unopened.length} action={<button type="button" className="ib-btn ib-btn--sm" onClick={() => onAnnounce(t("manage.now.unopenedText", {names: unopened.slice(0, SHOWN).map(task => `«${task.Name}»`).join(", ")}))}>{t("manage.now.announce")}</button>}>
            {unopened.slice(0, SHOWN).map(task => <Row key={task.ChallengeID} title={task.Name} />)}
        </Block>}
    </div>;
}
