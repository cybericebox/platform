"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useState} from "react";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {getAnalyticsOverview, type AnalyticsFeedItem, type AnalyticsOverview as Overview} from "@/api/manageAnalytics";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EmptyState} from "@/components/ui/EmptyState";
import {t} from "@/i18n/t";
import {percent} from "../analyticsModel";
import {AnalyticsExportButton} from "../AnalyticsExportButton";
import {AnalyticsFilterRow} from "../AnalyticsFilterRow";
import {AnalyticsPage} from "../AnalyticsPage";
import {AnalyticsStat, AnalyticsStatGrid} from "../AnalyticsStat";
import {InactiveBlock} from "../blocks/InactiveBlock";
import {MatrixBlock} from "../blocks/MatrixBlock";
import {ScoreBlock} from "../blocks/ScoreBlock";
import {StatusStrip} from "../StatusStrip";
import {useAnalyticsFilters, withFilters} from "../useAnalyticsFilters";

// Polls a little slower than the server's 10 s report cache.
export const OVERVIEW_POLL_SECONDS = 15;

const number = () => new Intl.NumberFormat(getLocale());
const feedTime = () => new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"});

export function feedText(item: AnalyticsFeedItem, teamMode = true): string {
    const vars = {team: item.TeamName, challenge: item.ChallengeName};
    switch (item.Kind) {
        case "first_blood": return t("manage.analytics.feed.firstBlood", vars);
        case "stand_failed": return t("manage.analytics.feed.standFailed", vars);
        case "team_created": return t(teamMode ? "manage.analytics.feed.teamCreated" : "manage.analytics.feed.teamCreatedSolo", vars);
        case "freeze_started": return t("manage.analytics.feed.freezeStarted");
    }
}

// The counters shown before the start: who has registered and how the teams look.
function RegistrationStats({overview, teamMode, href}: StatsProps) {
    const t = useT()
    const {Participants: people, Teams: teams} = overview;
    return <AnalyticsStatGrid label={t("manage.analytics.registration.label")}>
        <AnalyticsStat href={href("/manage/analytics/summary")} label={t("manage.analytics.stat.registered")} value={number().format(people.Registered)} hint={t("manage.analytics.stat.registeredHint")} />
        <AnalyticsStat href={href("/manage/analytics/summary")} label={t("manage.analytics.stat.approved")} value={number().format(people.Approved)} hint={t("manage.analytics.stat.approvedHint")} />
        <AnalyticsStat href={href("/manage/analytics/summary")} label={t("manage.analytics.stat.pending")} value={number().format(people.Pending)} hint={t("manage.analytics.stat.pendingHint")} />
        <AnalyticsStat href={href("/manage/analytics/summary")} label={t("manage.analytics.stat.invited")} value={number().format(people.Invited)} hint={t("manage.analytics.stat.invitedHint")} />
        {teamMode && <AnalyticsStat href={href("/manage/analytics/summary")} label={t("manage.analytics.stat.teams")} value={number().format(teams.Total)} note={t("manage.analytics.stat.teamsNote", {admitted: teams.Admitted, incomplete: teams.Incomplete})} hint={t("manage.analytics.stat.teamsHint")} />}
    </AnalyticsStatGrid>;
}

type StatsProps = {overview: Overview; teamMode: boolean; href: (path: string) => string};

function LiveStats({overview, teamMode, href}: StatsProps) {
    const t = useT()
    const {Participants: people, Teams: teams, Stands: stands} = overview;
    const standTotal = stands.Creating + stands.Ready + stands.Failed;
    return <AnalyticsStatGrid label={t("manage.analytics.stats.label")}>
        <AnalyticsStat href={href("/manage/analytics/summary")} label={t("manage.analytics.stat.registered")} value={number().format(people.Registered)} note={t("manage.analytics.stat.registeredNote", {approved: people.Approved})} hint={t("manage.analytics.stat.registeredHint")} />
        <AnalyticsStat href={href("/manage/analytics/summary")} label={t("manage.analytics.stat.active")} value={number().format(people.Active)} hint={t("manage.analytics.stat.activeHint")} />
        {teamMode && <AnalyticsStat href={href("/manage/analytics/summary")} label={t("manage.analytics.stat.teamsAdmitted")} value={number().format(teams.Admitted)} note={t("manage.analytics.stat.teamsIncomplete", {count: teams.Incomplete})} hint={t("manage.analytics.stat.teamsAdmittedHint")} />}
        <AnalyticsStat href={href("/manage/analytics/tasks")} label={t("manage.analytics.stat.attempts")} value={number().format(overview.Attempts)} note={t("manage.analytics.stat.attemptsNote", {correct: overview.Correct, share: percent(overview.Correct, overview.Attempts)})} hint={t("manage.analytics.stat.attemptsHint")} />
        <AnalyticsStat href={href("/manage/analytics/tasks")} label={t("manage.analytics.stat.solves")} value={number().format(overview.Solves)} hint={t(teamMode ? "manage.analytics.stat.solvesHint" : "manage.analytics.stat.solvesHintSolo")} />
        <AnalyticsStat href={href("/manage/analytics/tasks")} label={t("manage.analytics.stat.hints")} value={number().format(overview.HintsOpened)} hint={t("manage.analytics.stat.hintsHint")} />
        {standTotal > 0 && <AnalyticsStat href={href("/manage/analytics/teams")} label={t("manage.analytics.stat.stands")} value={number().format(stands.Ready)} note={t("manage.analytics.stat.standsNote", {failed: stands.Failed, creating: stands.Creating})} hint={t(teamMode ? "manage.analytics.stat.standsHint" : "manage.analytics.stat.standsHintSolo")} />}
    </AnalyticsStatGrid>;
}

function Feed({overview}: {overview: Overview}) {
    const t = useT()
    const {event} = useManager();
    // A failed stand is on «Зараз» with its button to rebuild: the feed tells only what that page does not.
    const items = (overview?.Feed ?? []).filter(item => item.Kind !== "stand_failed");
    return <section className="event-analytics__block" aria-label={t("manage.analytics.feed.title")}>
        <div className="event-analytics__block-head"><h2>{t("manage.analytics.feed.title")}</h2><p>{t("manage.analytics.feed.subtitle")}</p></div>
        <div className="event-analytics-feed">
            {items.length === 0 && <EmptyState picture="list" message={t("manage.analytics.feed.empty")} />}
            {items.length > 0 && <ol>{items.map(item => <li className="event-analytics-feed__item" key={`${item.Kind}-${item.At}-${item.TeamID ?? ""}-${item.ChallengeName}`}>
                <time className="event-analytics-feed__time" dateTime={item.At}>{feedTime().format(new Date(item.At))}</time>
                <span className="event-analytics-feed__text">{feedText(item, event.Participation === 1)}{item.Detail && <small>{item.Detail}</small>}</span>
            </li>)}</ol>}
        </div>
    </section>;
}

// «Хід заходу»: where the event is on the clock, the state tiles that lead to the detail, who solved what, who is
// idle, the score over time and the notable moments. Before the start only the registration tiles.
export function AnalyticsRun() {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const teamMode = event.Participation === 1;
    const filter = useAnalyticsFilters();
    const overview = useQuery({
        queryKey: ["event-analytics-overview", eventID, filter.period.from, filter.period.to],
        queryFn: () => getAnalyticsOverview(eventID, filter.period),
        // A final report does not change; a running event is re-read.
        refetchInterval: query => query.state.data?.Final ? false : OVERVIEW_POLL_SECONDS * 1000,
        refetchOnWindowFocus: false,
        // Changing the period keeps the page, and its filter, in place.
        placeholderData: keepPreviousData,
    });
    const data = overview.data;
    const updatedAt = overview.dataUpdatedAt;
    // The phase comes from the event itself, so the layout is the same before and after the data.
    const [mountedAt] = useState(() => Date.now());
    const started = Date.parse(event.StartTime) <= (updatedAt || mountedAt);
    const retry = () => void overview.refetch();
    const href = (path: string) => withFilters(path, filter);

    const status = <LiveStatus freshness={data?.Final ? {kind: "manual", onRefresh: retry, refreshing: overview.isFetching} : {kind: "polling", seconds: OVERVIEW_POLL_SECONDS, failing: overview.isError}} updatedAt={updatedAt} />;
    const actions = <>{status}<AnalyticsExportButton eventID={eventID} section="overview" period={filter.period} disabled={!data} /></>;
    const title = t("manage.analytics.run.title");
    const description = t("manage.analytics.run.description");

    if (!data) return <AnalyticsPage title={title} description={description} actions={actions}>
        <div className="event-analytics__block event-analytics__block--page">
            {overview.isPending ? <EventLoading event={event} label={t("manage.analytics.overview.loading")} /> : <EventLoadError message={t("manage.analytics.overview.loadFailed")} error={overview.error} onRetry={retry} />}
        </div>
    </AnalyticsPage>;

    return <AnalyticsPage title={title} description={description} actions={actions} filter={started ? <AnalyticsFilterRow filters={filter} team task /> : undefined}>
        <StatusStrip overview={data} />
        {started ? <LiveStats overview={data} teamMode={teamMode} href={href} /> : <RegistrationStats overview={data} teamMode={teamMode} href={href} />}
        {started && <>
            <MatrixBlock period={filter.period} team={filter.team} task={filter.task} />
            <InactiveBlock team={filter.team} />
            <ScoreBlock period={filter.period} team={filter.team} />
        </>}
        <Feed overview={data} />
    </AnalyticsPage>;
}
