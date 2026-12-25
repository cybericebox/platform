"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {X} from "lucide-react";
import type {AnalyticsPeriod} from "@/api/manageAnalytics";
import {getAnalyticsScores} from "@/api/manageAnalyticsTasks";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventSelect} from "@/components/ui/EventSelect";
import {AnalyticsChart} from "../AnalyticsChart";
import {useModeText} from "../modeText";
import {DEFAULT_TOP, MAX_CHOSEN_TEAMS, pickableTeams, scoreChartOption, scoresHaveData, TOP_OPTIONS} from "../progress/progressModel";
import {SectionBlock} from "../tasks/SectionBlock";
import "../tasks/tasks.css";

// Polls a little slower than the server's 10 s report cache.
export const PROGRESS_POLL_SECONDS = 30;

// The score over time: the leaders and the teams added to them, or only the one team the page is filtered by.
export function ScoreBlock({period, team}: {period: AnalyticsPeriod; team: string | null}) {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const {tm} = useModeText();
    const [top, setTop] = useState<number>(DEFAULT_TOP);
    const [added, setAdded] = useState<string[]>([]);
    const shownTop = team ? 0 : top;
    const chosen = team ? [team] : added;
    const scores = useQuery({queryKey: ["event-analytics-scores", eventID, period.from, period.to, shownTop, chosen], queryFn: () => getAnalyticsScores(eventID, period, shownTop, chosen),
        refetchInterval: PROGRESS_POLL_SECONDS * 1000, refetchOnWindowFocus: false, placeholderData: keepPreviousData});
    const data = scores.data;
    const teamName = (id: string) => data?.Teams.find(item => item.TeamID === id)?.Name ?? id;
    const controls = team ? undefined : <>
        <EventSelect ariaLabel={t("manage.analytics.progress.scores.top")} value={String(top)} options={TOP_OPTIONS.map(count => ({value: String(count), label: t("manage.analytics.progress.scores.topN", {count})}))} onValueChange={value => setTop(Number(value))} />
        <EventSelect ariaLabel={tm("manage.analytics.progress.scores.addTeam")} value="" placeholder={tm("manage.analytics.progress.scores.addTeam")} disabled={added.length >= MAX_CHOSEN_TEAMS || !data}
            options={pickableTeams(data, added)} emptyLabel={tm("manage.analytics.progress.scores.noTeams")} onValueChange={id => setAdded(current => current.includes(id) ? current : [...current, id])} />
    </>;
    return <SectionBlock title={t("manage.analytics.progress.scores.title")} subtitle={team ? undefined : tm("manage.analytics.progress.scores.subtitle")} hint={tm("manage.analytics.progress.scores.hint")} actions={controls}>
        {!team && added.length > 0 && <ul className="event-analytics-tasks__chips" aria-label={tm("manage.analytics.progress.scores.chosen")}>{added.map(id => <li className="event-analytics-tasks__chip" key={id}>
            <span>{teamName(id)}</span>
            <button type="button" aria-label={t("manage.analytics.progress.scores.remove", {team: teamName(id)})} onClick={() => setAdded(list => list.filter(item => item !== id))}><X size={12} aria-hidden="true" /></button>
        </li>)}</ul>}
        <AnalyticsChart event={event} state={scores.isPending ? "loading" : !data ? "error" : scoresHaveData(data) ? "ready" : "empty"} option={data ? scoreChartOption(data) : undefined} height={team ? 240 : 360}
            ariaLabel={t("manage.analytics.progress.scores.title")} loadingLabel={t("manage.analytics.progress.loading")} errorMessage={t("manage.analytics.progress.loadFailed")} emptyMessage={t("manage.analytics.progress.scores.empty")} onRetry={() => void scores.refetch()} error={scores.error} />
    </SectionBlock>;
}
