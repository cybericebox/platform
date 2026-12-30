"use client";

import {useQuery, keepPreviousData} from "@tanstack/react-query";
import {getAnalyticsReport, type AnalyticsReport} from "@/api/manageAnalyticsReport";
import {useAnalyticsFreshness} from "@/components/event/manage/analytics/useAnalyticsFreshness";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {EmptyState} from "@/components/ui/EmptyState";
import {tPlural} from "@/i18n/t";
import {useT} from "@/i18n/useT";
import {getLocale} from "@/utils/language";
import {AnalyticsPage} from "../AnalyticsPage";
import {useModeText} from "../modeText";
import {difficultyLabel, formatDuration, formatPercent} from "../tasks/tasksModel";
import {difficultyShares, firstSolvers, hardness, moduleShares, peakBucket, solveTimes} from "./reportModel";
import {Bars, Card, Lines} from "./ReportParts";
import {ReportFiles} from "./ReportFiles";
import {TaskMap} from "./TaskMap";
import "./report.css";

export const REPORT_POLL_SECONDS = 30;

const number = (value: number) => new Intl.NumberFormat(getLocale()).format(value);
const clock = (at: string) => new Intl.DateTimeFormat(getLocale(), {hour: "2-digit", minute: "2-digit"}).format(new Date(at));
const dayClock = (at: string) => new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"}).format(new Date(at));

// «Звіт»: the story of the event in conclusions and pictures; the files of it are in «⋯».
export function ReportPage() {
    const t = useT();
    const {event} = useManager();
    const {over, read: freshness} = useAnalyticsFreshness(REPORT_POLL_SECONDS);
    const report = useQuery({queryKey: ["event-analytics-report", event.EventID], queryFn: () => getAnalyticsReport(event.EventID), ...freshness, placeholderData: keepPreviousData});
    const data = report.data;
    const actions = <>
        {!over && <LiveStatus freshness={{kind: "polling", seconds: REPORT_POLL_SECONDS, failing: report.isError}} updatedAt={report.dataUpdatedAt} />}
        <ReportFiles eventID={event.EventID} ready={data?.Final === true} />
    </>;
    return <AnalyticsPage title={t("manage.report.title")} actions={actions}>
        {report.isPending ? <EventLoading event={event} label={t("manage.report.loading")} />
            : !data ? <EventLoadError message={t("manage.report.loadFailed")} error={report.error} onRetry={() => void report.refetch()} />
            : data.Totals.Answers === 0 ? <EmptyState picture="columns" message={t("manage.report.empty")} />
            : <Report report={data} />}
    </AnalyticsPage>;
}

function Report({report}: {report: AnalyticsReport}) {
    const t = useT();
    const {teamMode, tm} = useModeText();
    const totals = report.Totals;
    // A long event names its hours with the day, a bucket wider than an hour too.
    const long = report.Buckets.length > 0 && Date.parse(report.Buckets[report.Buckets.length - 1].At) - Date.parse(report.Buckets[0].At) >= 86_400_000;
    const stamp = long ? dayClock : clock;
    const solveCount = (value: number) => tPlural("manage.report.solves", value);
    const teamCount = (value: number) => tPlural(teamMode ? "manage.analytics.teamsCount" : "manage.analytics.peopleCount", value);
    const peak = peakBucket(report);
    // Only the hours something happened in: the empty days before and after say nothing.
    const first = report.Buckets.findIndex(bucket => bucket.Solves > 0);
    const buckets = first < 0 ? [] : report.Buckets.slice(first, report.Buckets.findLastIndex(bucket => bucket.Solves > 0) + 1);
    const every = Math.max(1, Math.ceil(buckets.length / 8));
    const most = Math.max(1, ...report.Buckets.map(bucket => bucket.Solves));
    // Two equally busy hours, or two equally strong modules: no title names one of them.
    const tiedHours = report.Buckets.filter(bucket => bucket.Solves === most).length > 1;
    const leader = report.Teams[0];
    const headline = !leader || leader.Points === 0 ? t("manage.report.moments.quiet")
        : tm(report.Final ? "manage.report.moments.won" : "manage.report.moments.leads", {name: leader.Name}) + (report.LeaderChanges > 0 ? `: ${tPlural("manage.report.moments.changes", report.LeaderChanges)}` : "");
    const hard = hardness(report);
    const modules = moduleShares(report);
    const levels = difficultyShares(report);
    const tiedModules = modules.length > 1 && formatPercent(modules[0].share) === formatPercent(modules[1].share);
    const timedLevels = levels.filter(level => level.seconds !== null);
    const longestLevel = Math.max(1, ...timedLevels.map(level => level.seconds!));
    const times = solveTimes(report);
    const firsts = firstSolvers(report);
    const funnel: [string, number][] = [
        ["registered", totals.Registered], ...(teamMode ? [["inTeams", totals.InTeams] as [string, number]] : []), ["entered", totals.Entered], ["scored", totals.Scored],
    ];
    const hints = report.Hints && report.Hints.Opened > 0 ? report.Hints : null;
    const stands = report.Stands && report.Stands.Deployed > 0 ? report.Stands : null;
    const people = report.PeopleHidden ? [] : report.TopParticipants;
    const facts: [string, string][] = [
        [number(totals.Teams), tPlural(teamMode ? "manage.report.fact.teams" : "manage.report.fact.people", totals.Teams)],
        ...(teamMode ? [[t("manage.analytics.teams.of", {solved: totals.Entered, total: totals.Registered}), t("manage.report.fact.played")] as [string, string]] : []),
        [number(totals.Solves), tPlural("manage.report.fact.solves", totals.Solves)],
        [t("manage.analytics.teams.of", {solved: totals.SolvedTasks, total: totals.Tasks}), t("manage.report.fact.tasks")],
        [formatPercent(totals.Wrong / totals.Answers), t("manage.report.fact.wrong")],
        ...(totals.FirstSolveAt ? [[stamp(totals.FirstSolveAt), t("manage.report.fact.first")] as [string, string]] : []),
    ];
    return <div className="event-report">
        <dl className="event-report__facts">{facts.map(([value, label]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>

        <div className="event-report__row is-wide">
            {peak && peak.Solves > 0 && <Card title={tiedHours ? t("manage.report.hours.plain") : t("manage.report.hours.title", {time: stamp(peak.At), solves: solveCount(peak.Solves)})} sub={tiedHours ? undefined : t("manage.report.hours.sub")}>
                <ol className="event-report__columns">{buckets.map((bucket, index) => <li key={bucket.At} className={bucket.Solves === most ? "is-peak" : undefined} aria-label={`${stamp(bucket.At)}: ${solveCount(bucket.Solves)}`}>
                    <b aria-hidden="true">{bucket.Solves || ""}</b><i style={{height: `${bucket.Solves / most * 100}%`}} /><span aria-hidden="true">{index % every === 0 ? clock(bucket.At) : ""}</span>
                </li>)}</ol>
            </Card>}
            {report.Moments.length > 0 && <Card title={headline} sub={t("manage.report.moments.sub")}>
                <ul className="event-report__moments">{report.Moments.map((moment, index) => <li key={`${moment.At}-${index}`}>
                    <time dateTime={moment.At}>{stamp(moment.At)}</time>
                    <span>{t(`manage.report.moment.${moment.Kind}`, {name: moment.TeamName})}{moment.TaskName && <small>{t("manage.report.moment.task", {task: moment.TaskName, points: moment.Points})}</small>}</span>
                </li>)}</ul>
            </Card>}
        </div>

        <div className="event-report__row">
            {totals.Registered > 0 && <Card title={t("manage.report.funnel.title", {share: formatPercent(totals.Scored / totals.Registered)})} sub={t("manage.report.funnel.sub")}>
                <Bars rows={funnel.map(([key, value]) => ({key, label: t(`manage.report.funnel.${key}`), share: value / totals.Registered, value: number(value)}))} />
            </Card>}
            {timedLevels.length > 0 && times.longest.length > 0 && <Card title={t("manage.report.time.title", {task: times.longest[0].Name, time: formatDuration(times.longest[0].MedianSeconds)})} sub={t("manage.report.time.sub")}>
                <Bars rows={timedLevels.map(level => ({key: level.level, label: difficultyLabel(level.level), share: level.seconds! / longestLevel, value: formatDuration(level.seconds)}))} />
            </Card>}
        </div>

        <Card title={hard.unsolved.length > 0 ? tPlural("manage.report.map.unsolved", hard.unsolved.length) : t("manage.report.map.allSolved")} sub={tm("manage.report.map.sub")}>
            <TaskMap report={report} teamLabel={tm("manage.analytics.progress.matrix.col.team")} />
        </Card>

        <div className="event-report__row">
            {modules.length > 0 && <Card title={tiedModules ? t("manage.report.modules.plain") : t("manage.report.modules.title", {name: modules[0].name})} sub={t("manage.report.modules.sub")}>
                <Bars rows={modules.map(module => ({key: module.id, label: module.name, share: module.share, value: formatPercent(module.share)}))} />
                <h3>{t("manage.report.modules.levels")}</h3>
                <Bars rows={levels.map(level => ({key: level.level, label: difficultyLabel(level.level), share: level.share, value: formatPercent(level.share)}))} />
            </Card>}
            {hard.hardest.length > 0 && <Card title={t("manage.report.hard.title", {task: hard.hardest[0].Name})}>
                <Lines title={t("manage.report.hard.hardest")} rows={hard.hardest.map(task => ({key: task.ChallengeID, label: task.Name, value: t("manage.analytics.teams.of", {solved: task.Solved, total: report.Teams.length})}))} />
                <Lines title={t("manage.report.hard.easiest")} rows={hard.easiest.map(task => ({key: task.ChallengeID, label: task.Name, value: t("manage.analytics.teams.of", {solved: task.Solved, total: report.Teams.length})}))} />
                {hard.unsolved.length > 0 && <Lines title={t("manage.report.hard.unsolved")} rows={hard.unsolved.slice(0, 4).map(task => ({key: task.ChallengeID, label: task.Name, value: task.Tried > 0 ? teamCount(task.Tried) : t("manage.report.hard.untried")}))} />}
            </Card>}
            {firsts.length > 0 && <Card title={t("manage.report.first.title", {name: firsts[0].name})} sub={t("manage.report.first.sub")}>
                <Lines rows={firsts.map(row => ({key: row.name, label: row.name, value: tPlural("manage.report.tasks", row.tasks)}))} />
                <Lines title={t("manage.report.first.byModule")} rows={modules.filter(module => module.first).map(module => ({key: module.id, label: module.name, value: `${module.first.FirstTeam} · ${stamp(module.first.FirstAt!)}`}))} />
            </Card>}
        </div>

        <div className="event-report__row">
            {people.length > 0 && <Card title={t("manage.report.people.title", {name: people[0].Name})} sub={t("manage.report.people.sub")}>
                <Lines rows={people.map((person, index) => ({key: `${person.Name}-${index}`, label: `${index + 1}. ${person.Name}`, note: [teamMode ? person.TeamName : "", solveCount(person.Solves)].filter(Boolean).join(" · "), value: number(person.Points)}))} />
            </Card>}
            {times.fastest.length > 0 && <Card title={t("manage.report.tasksTime.title", {task: times.fastest[0].Name, time: formatDuration(times.fastest[0].MedianSeconds)})} sub={t("manage.report.tasksTime.sub")}>
                <Lines title={t("manage.report.tasksTime.longest")} rows={times.longest.map(task => ({key: task.ChallengeID, label: task.Name, value: formatDuration(task.MedianSeconds)}))} />
                <Lines title={t("manage.report.tasksTime.fastest")} rows={times.fastest.map(task => ({key: task.ChallengeID, label: task.Name, value: formatDuration(task.MedianSeconds)}))} />
            </Card>}
            {(hints || stands) && <Card title={hints ? t("manage.report.hints.title", {share: formatPercent(hints.SolvedAfter / hints.Opened)}) : t("manage.report.stands.title")} sub={hints ? t("manage.report.hints.sub") : undefined}>
                {hints && <>
                    <Bars rows={[["after", hints.SolvedAfter], ["never", hints.Opened - hints.SolvedAfter]].map(([key, value]) => ({key: String(key), label: t(`manage.report.hints.${key}`), share: Number(value) / hints.Opened, value: number(Number(value))}))} />
                    {hints.ByTask.length > 0 && <Lines title={t("manage.report.hints.where")} rows={hints.ByTask.slice(0, 8).map(task => ({key: task.Name, label: task.Name, value: number(task.Count)}))} />}
                </>}
                {stands && <Lines title={hints ? t("manage.report.stands.title") : undefined} rows={[{key: "deployed", label: t("manage.report.stands.deployed"), value: number(stands.Deployed)}, {key: "failures", label: t("manage.report.stands.failures"), value: number(stands.Failures)}]} />}
            </Card>}
        </div>
    </div>;
}
