"use client";

import {useQuery} from "@tanstack/react-query";
import {Details} from "@ui/page/Details";
import {getAnalyticsTeam, type AnalyticsTeamRow} from "@/api/manageAnalyticsTeams";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {useManager} from "@/components/event/manage/ManagerShell";
import {tPlural} from "@/i18n/t";
import {useT} from "@/i18n/useT";
import {getLocale} from "@/utils/language";
import {useModeText} from "../modeText";
import {Part} from "../Part";

const stamp = () => new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});

// The block of one team beside the table: what it solved by module, where it stopped, who did what, what it did last.
export function TeamPanel({eventID, team, meta, onClose}: {eventID: string; team: AnalyticsTeamRow; meta: string; onClose: () => void}) {
    const t = useT();
    const {teamMode} = useModeText();
    const {event} = useManager();
    // The row moving (a new action) reads the block again.
    const read = useQuery({queryKey: ["event-analytics-team", eventID, team.TeamID, team.LastActionAt], queryFn: () => getAnalyticsTeam(eventID, team.TeamID), placeholderData: previous => previous?.Team.TeamID === team.TeamID ? previous : undefined, refetchOnWindowFocus: false, retry: false});
    const data = read.data;
    return <Details title={team.Name} meta={meta} onClose={onClose}>
        {!data ? read.isError ? <EventLoadError compact message={t("manage.analytics.teams.detailFailed")} error={read.error} onRetry={() => void read.refetch()} />
            : <EventLoading event={event} label={t("manage.analytics.teams.detailLoading")} /> : <>
            <Part title={t("manage.analytics.teams.byModule")} empty={data.Modules.length ? undefined : t("manage.analytics.tasks.empty")}>
                <ul>{data.Modules.map(module => <li key={module.ModuleID}><span>{module.Name}</span><span>{t("manage.analytics.teams.of", {solved: module.Solved, total: module.Tasks})}</span></li>)}</ul>
            </Part>
            <Part title={t("manage.analytics.teams.stuck")} empty={data.Stuck.length ? undefined : t("manage.analytics.teams.stuckNone")}>
                <ul>{data.Stuck.map(task => <li key={task.ChallengeID}><span>{task.Name}</span><span>{tPlural("manage.analytics.wrongCount", task.Wrong)} · {stamp().format(new Date(task.LastAt))}</span></li>)}</ul>
            </Part>
            {teamMode && !data.PeopleHidden && <Part title={t("manage.analytics.teams.members")} empty={data.Members.length ? undefined : t("manage.analytics.teams.membersNone")}>
                <ul>{data.Members.map(member => <li key={member.UserID} className="is-long"><span>{member.Name}</span><span>{member.Solved.join(", ") || t("manage.analytics.teams.nothing")}</span></li>)}</ul>
            </Part>}
            <Part title={t("manage.analytics.teams.actions")} empty={data.Actions.length ? undefined : t("manage.analytics.teams.never")}>
                <ul>{data.Actions.map((action, index) => <li key={`${action.At}-${index}`}><span>{t(`manage.analytics.teams.action.${action.Kind}`, {task: action.Challenge})}</span><span>{stamp().format(new Date(action.At))}</span></li>)}</ul>
            </Part>
        </>}
    </Details>;
}
