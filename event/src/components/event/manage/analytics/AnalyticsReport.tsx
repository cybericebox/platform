"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {toastFailure} from "@/components/ui/toastApiError";
import {Download, Printer} from "lucide-react";
import {downloadManageFile} from "@/api/csvDownload";
import {getAnalyticsReport, REPORT_BUNDLE_PATH, reportFileName, type AnalyticsReport as Report, type ReportRank, type ReportTask} from "@/api/manageAnalyticsReport";
import {ManageTable} from "@/components/event/manage/ManageTable";
import {useManager} from "@/components/event/manage/ManagerShell";
import {useCanExport} from "@/components/event/manage/managerContext";
import {SortHeader} from "@/components/event/manage/TableFilters";
import {sortRows, type SortValue} from "@/components/event/manage/tableFilterModel";
import {useTableState} from "@/components/event/manage/useTableState";
import {EventButton} from "@/components/ui/EventButton";
import {percent} from "./analyticsModel";
import {formatCount, formatDateTime, formatDuration, noValue} from "./analyticsFormat";
import {AnalyticsChart} from "./AnalyticsChart";
import {AnalyticsStat, AnalyticsStatGrid} from "./AnalyticsStat";
import {useModeText} from "./modeText";
import {funnelOption, rankingOption, taskRatesOption} from "./reportCharts";
import "./analyticsReport.css";

function ChartBlock({title, subtitle, option, ready, height = 300, emptyMessage, emptyPicture = "bars"}: {title: string; subtitle?: string; option: () => object; ready: boolean; height?: number; emptyMessage: string; emptyPicture?: "bars" | "columns"}) {
    const t = useT()
    const {event} = useManager();
    return <section className="event-analytics__block event-report__block" aria-label={title}>
        <div className="event-analytics__block-head"><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <AnalyticsChart event={event} state={ready ? "ready" : "empty"} option={ready ? option() : undefined} height={height} emptyPicture={emptyPicture}
            ariaLabel={title} loadingLabel={t("manage.analytics.report.loading")} errorMessage={t("manage.analytics.report.loadFailed")} emptyMessage={emptyMessage} />
    </section>;
}

function KeyNumbers({report}: {report: Report}) {
    const t = useT()
    const stands = report.Stands;
    const {teamMode, tm} = useModeText();
    return <AnalyticsStatGrid label={t("manage.analytics.report.numbers.label")}>
        <AnalyticsStat label={t("manage.analytics.stat.registered")} value={formatCount(report.Participants.Registered)} note={t("manage.analytics.stat.registeredNote", {approved: report.Participants.Approved})} hint={t("manage.analytics.stat.registeredHint")} />
        {teamMode && <AnalyticsStat label={t("manage.analytics.stat.teamsAdmitted")} value={formatCount(report.Teams.Admitted)} note={t("manage.analytics.stat.teamsIncomplete", {count: report.Teams.Incomplete})} hint={t("manage.analytics.stat.teamsAdmittedHint")} />}
        <AnalyticsStat label={t("manage.analytics.report.stat.tasks")} value={formatCount(report.Tasks)} hint={t("manage.analytics.report.stat.tasksHint")} />
        <AnalyticsStat label={t("manage.analytics.stat.attempts")} value={formatCount(report.Attempts)} note={t("manage.analytics.stat.attemptsNote", {correct: report.Correct, share: percent(report.Correct, report.Attempts)})} hint={t("manage.analytics.stat.attemptsHint")} />
        <AnalyticsStat label={t("manage.analytics.stat.solves")} value={formatCount(report.Solves)} hint={tm("manage.analytics.stat.solvesHint")} />
        <AnalyticsStat label={t("manage.analytics.stat.hints")} value={formatCount(report.HintsOpened)} hint={t("manage.analytics.stat.hintsHint")} />
        {stands && <AnalyticsStat label={t("manage.analytics.report.stat.stands")} value={`${formatCount(stands.Ready)} / ${formatCount(stands.Teams)}`} note={t("manage.analytics.report.stat.standsNote", {failed: stands.Failed, failures: stands.Failures, deploy: formatDuration(stands.DeployAvgSeconds)})} hint={tm("manage.analytics.report.stat.standsHint")} />}
    </AnalyticsStatGrid>;
}

// A table of the report: the server order until a column is chosen.
function useSorted<T>(rows: T[], prefix: string, valueOf: (row: T, key: string) => SortValue) {
    const table = useTableState([], {key: "order", desc: false}, {prefix});
    const head = (column: string, label: string) => <SortHeader columnKey={column} label={label} sort={table.sort} onSort={table.setSort} />;
    return {sorted: sortRows(rows, table.sort, valueOf), head};
}

function RankingTable({rows}: {rows: ReportRank[]}) {
    const t = useT()
    const {event} = useManager();
    const {tm} = useModeText();
    const {sorted, head} = useSorted(rows, "rank.", (row, key) => key === "rank" ? row.Rank : key === "name" ? row.Name : key === "points" ? row.Points
        : key === "solved" ? row.Solved : key === "attempts" ? row.Attempts : key === "lastSolve" ? row.LastSolveAt : null);
    return <ManageTable cards event={event} state={rows.length === 0 ? "empty" : "ready"} loadingLabel={t("manage.analytics.report.loading")} errorMessage={t("manage.analytics.report.loadFailed")}
        emptyMessage={tm("manage.analytics.report.ranking.empty")} emptyPicture="table" onRetry={() => undefined}
        head={<tr>
            {head("rank", t("manage.analytics.report.col.rank"))}
            {head("name", tm("manage.analytics.report.col.team"))}
            {head("points", t("manage.analytics.report.col.points"))}
            {head("solved", t("manage.analytics.report.col.solved"))}
            {head("attempts", t("manage.analytics.report.col.attempts"))}
            {head("lastSolve", t("manage.analytics.report.col.lastSolve"))}
        </tr>}>
        <tbody>{sorted.map(row => <tr key={row.TeamID}>
            <td><strong>{row.Rank}</strong></td>
            <td><div className="event-manage-table__person"><strong>{row.Name}</strong>{!row.Individual && <small>{t("manage.analytics.report.members", {count: row.Members})}</small>}</div></td>
            <td>{formatCount(row.Points)}</td>
            <td>{formatCount(row.Solved)}</td>
            <td>{formatCount(row.Attempts)}</td>
            <td className="event-manage-table__nowrap">{formatDateTime(row.LastSolveAt)}</td>
        </tr>)}</tbody>
    </ManageTable>;
}

function TasksTable({rows}: {rows: ReportTask[]}) {
    const t = useT()
    const {event} = useManager();
    const {tm} = useModeText();
    const {sorted, head} = useSorted(rows, "tasks.", (row, key) => key === "name" ? row.Name : key === "points" ? row.Points : key === "tried" ? row.TeamsAttempted
        : key === "solves" ? row.Solves : key === "rate" ? row.TeamsAttempted > 0 ? row.SolveRate : null : key === "attempts" ? row.Attempts
        : key === "hints" ? row.HintsUnlocked : key === "firstBlood" ? row.FirstSolveAt : null);
    return <ManageTable cards event={event} state={rows.length === 0 ? "empty" : "ready"} loadingLabel={t("manage.analytics.report.loading")} errorMessage={t("manage.analytics.report.loadFailed")}
        emptyMessage={t("manage.analytics.report.tasks.empty")} emptyPicture="table" onRetry={() => undefined}
        head={<tr>
            {head("name", t("manage.analytics.report.col.task"))}
            {head("points", t("manage.analytics.report.col.points"))}
            {head("tried", tm("manage.analytics.report.col.teamsTried"))}
            {head("solves", t("manage.analytics.report.col.solves"))}
            {head("rate", t("manage.analytics.report.col.solveRate"))}
            {head("attempts", t("manage.analytics.report.col.attempts"))}
            {head("hints", t("manage.analytics.report.col.hints"))}
            {head("firstBlood", t("manage.analytics.report.col.firstBlood"))}
        </tr>}>
        <tbody>{sorted.map(row => <tr key={row.ChallengeID}>
            <td><strong>{row.Name}</strong></td>
            <td>{formatCount(row.Points)}</td>
            <td>{formatCount(row.TeamsAttempted)}</td>
            <td>{formatCount(row.Solves)}</td>
            <td>{row.TeamsAttempted > 0 ? `${Math.round(row.SolveRate * 100)}%` : noValue}</td>
            <td>{formatCount(row.Attempts)}</td>
            <td>{formatCount(row.HintsUnlocked)}</td>
            <td><div className="event-manage-table__person"><strong>{row.FirstSolveTeam || noValue}</strong>{row.FirstSolveAt && <small>{formatDateTime(row.FirstSolveAt)}</small>}</div></td>
        </tr>)}</tbody>
    </ManageTable>;
}

// “Event report” (§6.8): the summary of a finished event. It is a normal page on screen and a clean document in
// print: the browser's “Save as PDF” makes the PDF (the backend has no PDF renderer); the tables come as a ZIP of CSV.
export function useReport() {
    const {event} = useManager();
    return useQuery({queryKey: ["event-analytics-report", event.EventID], queryFn: () => getAnalyticsReport(event.EventID), refetchInterval: false, refetchOnWindowFocus: false});
}

export function ReportActions({ready}: {ready: boolean}) {
    const t = useT()
    const eventID = useManager().event.EventID;
    const canExport = useCanExport();
    const [downloading, setDownloading] = useState(false);

    async function download() {
        setDownloading(true);
        try {await downloadManageFile(eventID, REPORT_BUNDLE_PATH, reportFileName(), "application/zip");}
        catch (failure) {toastFailure(failure, t("manage.analytics.exportFailed"));}
        finally {setDownloading(false);}
    }

    return canExport && <div className="event-report__actions">
        <button className="ib-btn" type="button" disabled={!ready} onClick={() => window.print()}><Printer size={16} aria-hidden="true" /> {t("manage.analytics.report.print")}</button>
        <EventButton className="ib-btn" type="button" disabled={!ready || downloading} busy={downloading} busyLabel={t("common.busy.preparing")} onClick={() => void download()}><Download size={16} aria-hidden="true" /> {t("manage.analytics.report.download")}</EventButton>
    </div>;
}

// The numbers, places and tasks of a finished event.
export function ReportSections({report}: {report: Report}) {
    const t = useT()
    const {teamMode, tm} = useModeText();
    return <>
        <header className="event-report__head">
            <h2>{report.EventName}</h2>
            <p>{t("manage.analytics.report.period", {from: formatDateTime(report.StartAt), to: formatDateTime(report.FinishAt)})}</p>
            <p>{t("manage.analytics.report.generated", {at: formatDateTime(report.GeneratedAt)})}</p>
        </header>
        <KeyNumbers report={report} />
        {teamMode && <ChartBlock title={t("manage.analytics.report.funnel.teams.title")} subtitle={t("manage.analytics.report.funnel.teams.subtitle")} option={() => funnelOption(report.TeamFunnel, "teams")} ready={report.TeamFunnel.some(step => step.Count > 0)} height={220} emptyMessage={t("manage.analytics.report.funnel.empty")} />}
        <section className="event-report__section" aria-label={t("manage.analytics.report.ranking.title")}>
            <div className="event-analytics__block-head"><h2>{t("manage.analytics.report.ranking.title")}</h2><p>{tm("manage.analytics.report.ranking.subtitle")}</p></div>
            <ChartBlock title={tm("manage.analytics.report.ranking.chart")} option={() => rankingOption(report)} ready={report.Ranking.some(row => row.Points > 0)} height={320} emptyMessage={tm("manage.analytics.report.ranking.empty")} />
            <RankingTable rows={report.Ranking} />
        </section>
        <section className="event-report__section" aria-label={t("manage.analytics.report.tasks.title")}>
            <div className="event-analytics__block-head"><h2>{t("manage.analytics.report.tasks.title")}</h2><p>{tm("manage.analytics.report.tasks.subtitle")}</p></div>
            <ChartBlock title={t("manage.analytics.report.tasks.chart")} option={() => taskRatesOption(report)} ready={report.TaskRows.some(row => row.TeamsAttempted > 0)} height={320} emptyMessage={t("manage.analytics.report.tasks.chartEmpty")} emptyPicture="columns" />
            <TasksTable rows={report.TaskRows} />
        </section>
    </>;
}
