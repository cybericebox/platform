"use client";

import {HiddenMark} from "@/components/event/manage/HiddenMark";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Details} from "@ui/page/Details";
import {getAnalyticsChoices, getAnalyticsTaskDetail, getAnalyticsWrongAnswers, type AnalyticsTaskRow} from "@/api/manageAnalyticsTasks";
import {wholeEvent} from "@/api/manageAnalytics";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {useManager} from "@/components/event/manage/ManagerShell";
import {tPlural} from "@/i18n/t";
import {useT} from "@/i18n/useT";
import {getLocale} from "@/utils/language";
import {useModeText} from "../modeText";
import {HiddenAnswer} from "@ui/answer/HiddenAnswer";
import {Part} from "../Part";
import {useAnalyticsAccess} from "../useAnalyticsAccess";
import {TaskChoices} from "./TaskChoices";
import {difficultyLabel, formatDuration} from "./tasksModel";
import "./tasks.css";

const stamp = () => new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});

// What the answers were, for those who may read them. A choice or a matching task shows what was chosen, which also
// says what is right, so it opens by its own button; a typed one shows the most common wrong texts, each behind an eye.
function Answers({eventID, challengeID}: {eventID: string; challengeID: string}) {
    const t = useT();
    const {teamMode} = useModeText();
    const {event} = useManager();
    const teams = teamMode ? "manage.analytics.teamsCount" : "manage.analytics.peopleCount";
    const [chosenShown, setChosenShown] = useState(false);
    const choices = useQuery({queryKey: ["event-analytics-choices", eventID, challengeID], queryFn: () => getAnalyticsChoices(eventID, challengeID, wholeEvent), refetchOnWindowFocus: false, retry: false});
    const typed = !!choices.data && choices.data.Variants.length === 0;
    const wrong = useQuery({queryKey: ["event-analytics-wrong-answers", eventID, challengeID], queryFn: () => getAnalyticsWrongAnswers(eventID, challengeID, wholeEvent), enabled: typed, refetchOnWindowFocus: false, retry: false});
    const title = t(typed || !choices.data ? "manage.analytics.tasks.detail.wrong" : "manage.analytics.tasks.detail.choices");
    const failed = choices.isError ? choices : wrong.isError ? wrong : null;
    return <Part title={title}>
        {failed ? <EventLoadError compact message={t("manage.analytics.tasks.detail.wrongFailed")} error={failed.error} onRetry={() => void failed.refetch()} />
            : choices.isPending || (typed && wrong.isPending) ? <EventLoading event={event} label={t("manage.analytics.tasks.detail.loading")} />
            : !typed ? chosenShown ? <TaskChoices choices={choices.data!} /> : <button type="button" className="ib-btn" onClick={() => setChosenShown(true)}>{t("manage.analytics.tasks.detail.showChoices")}</button>
            : wrong.data!.Answers.length === 0 ? <p>{t("manage.analytics.tasks.detail.wrongEmpty")}</p>
            : <ul>{wrong.data!.Answers.map(answer => <li key={answer.Answer}>
                <HiddenAnswer value={answer.Answer} />
                <span>{tPlural("manage.analytics.times", answer.Attempts)} · {tPlural(teams, answer.Teams)}</span>
            </li>)}</ul>}
    </Part>;
}

// The block of one task beside the table: who was first, who tried and failed, what they answered, whether a hint helped.
export function TaskPanel({eventID, task, onClose}: {eventID: string; task: AnalyticsTaskRow; onClose: () => void}) {
    const t = useT();
    const {teamMode, tm} = useModeText();
    const {event} = useManager();
    const access = useAnalyticsAccess(eventID);
    const detail = useQuery({queryKey: ["event-analytics-task", eventID, task.ChallengeID], queryFn: () => getAnalyticsTaskDetail(eventID, task.ChallengeID, wholeEvent), refetchOnWindowFocus: false, retry: false});
    const hint = detail.data?.HintEffect.With;
    const failed = detail.data?.FailedTeams ?? [];
    return <Details title={task.Name} meta={[task.ModuleName, difficultyLabel(task.Difficulty), t("manage.analytics.tasks.points", {points: task.Points})].join(" · ")} onClose={onClose}>
        <Part title={tm("manage.analytics.tasks.detail.firstSolve")} empty={task.FirstBloodTeam ? undefined : tm("manage.analytics.tasks.detail.noSolve")}>
            <ul><li><span>{task.FirstBloodTeam}</span><span>{task.FirstBloodAt && stamp().format(new Date(task.FirstBloodAt))}</span></li></ul>
        </Part>
        {detail.isError ? <EventLoadError compact message={t("manage.analytics.tasks.detail.loadFailed")} error={detail.error} onRetry={() => void detail.refetch()} />
            : !detail.data ? <EventLoading event={event} label={t("manage.analytics.tasks.detail.loading")} />
            : <Part title={failed.length ? `${t("manage.analytics.tasks.detail.stuck")} · ${tPlural(teamMode ? "manage.analytics.teamsCount" : "manage.analytics.peopleCount", failed.length)}` : t("manage.analytics.tasks.detail.stuck")} empty={failed.length ? undefined : tm("manage.analytics.tasks.detail.failedEmpty")}>
                <ul>{failed.map(team => <li key={team.TeamID}><span>{team.TeamName}{team.Hidden && <> <HiddenMark moderators={team.Moderators} /></>}</span><span>{tPlural("manage.analytics.wrongCount", team.Attempts)} · {stamp().format(new Date(team.LastAttemptAt))}</span></li>)}</ul>
            </Part>}
        {access.data?.Answers && <Answers eventID={eventID} challengeID={task.ChallengeID} />}
        {hint && <Part title={t("manage.analytics.tasks.detail.hintTitle")} empty={hint.Teams === 0 ? t("manage.analytics.tasks.detail.hintNone") : undefined}>
            <p>{tm(hint.MedianSeconds === null ? "manage.analytics.tasks.detail.hintLineNoTime" : "manage.analytics.tasks.detail.hintLine", {opened: hint.Teams, solved: hint.Solved, time: formatDuration(hint.MedianSeconds)})}</p>
        </Part>}
    </Details>;
}
