"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useState} from "react";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {getAnalyticsTasks} from "@/api/manageAnalyticsTasks";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageTable, type ManageTableState} from "@/components/event/manage/ManageTable";
import {SortHeader, TableToolbar} from "@/components/event/manage/TableFilters";
import {sortRows, type FilterSpec} from "@/components/event/manage/tableFilterModel";
import {useTableState} from "@/components/event/manage/useTableState";
import {useModeText} from "../modeText";
import {AnalyticsExportButton} from "../AnalyticsExportButton";
import {AnalyticsPage} from "../AnalyticsPage";
import {AnalyticsFilterRow} from "../AnalyticsFilterRow";
import {AnalyticsStat, AnalyticsStatGrid} from "../AnalyticsStat";
import {useAnalyticsFilters} from "../useAnalyticsFilters";
import {HelpHead, SectionBlock} from "./SectionBlock";
import {TaskDrawer} from "./TaskDrawer";
import {
    allModules, difficultyLabel, filterTasks, formatDuration, formatPercent, moduleOptions,
    taskFiltersActive, taskSortValue, taskTotals, type TaskFilters,
} from "./tasksModel";
import "./tasks.css";

// Polls a little slower than the server's 10 s report cache.
export const TASKS_POLL_SECONDS = 30;

const number = () => new Intl.NumberFormat(getLocale());
const solveTime = () => new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});

// “Task” (§6.3): the per-task table and the module summary; a click on a task opens its drawer.
export function AnalyticsTasks() {
    const t = useT()
    const {tm} = useModeText();
    const {event} = useManager();
    const eventID = event.EventID;
    const filter = useAnalyticsFilters();
    const [openID, setOpenID] = useState<string | null>(null);
    const tasks = useQuery({
        queryKey: ["event-analytics-tasks", eventID, filter.period.from, filter.period.to],
        queryFn: () => getAnalyticsTasks(eventID, filter.period),
        refetchInterval: TASKS_POLL_SECONDS * 1000,
        refetchOnWindowFocus: false,
        // Changing the period keeps the page, and its filter, in place.
        placeholderData: keepPreviousData,
    });
    const data = tasks.data;
    // The first option of each list is “all of them”, which a filter does not need.
    const specs: FilterSpec[] = [
        {key: "module", param: "module", kind: "one", label: t("manage.analytics.tasks.filter.module"), options: moduleOptions(data?.Modules ?? []).slice(1)},
    ];
    const table = useTableState(specs, {key: "order", desc: false});
    const modules = useTableState([], {key: "order", desc: false}, {prefix: "modules."});
    const filters: TaskFilters = {search: table.search, module: table.drafts.module?.values?.[0] ?? allModules};
    const rows = sortRows(filterTasks(data?.Tasks ?? [], filters).filter(row => !filter.task || row.ChallengeID === filter.task), table.sort, taskSortValue);
    const moduleRows = sortRows(data?.Modules ?? [], modules.sort, (row, key) => key === "module" ? row.ModuleName : key === "tasks" ? row.Tasks : key === "attempts" ? row.Attempts
        : key === "tried" ? row.TeamsTried : key === "solves" ? row.Solves : key === "rate" ? row.TeamsTried > 0 ? row.SolveRate : null : null);
    const head = (column: string, label: string, numeric = false) => <HelpHead column={column} label={label} numeric={numeric} hint={tm(`manage.analytics.tasks.col.${column}Hint`)} sort={table.sort} onSort={table.setSort} />;
    const moduleHead = (column: string, label: string, numeric = true) => <SortHeader columnKey={column} label={label} numeric={numeric} sort={modules.sort} onSort={modules.setSort} />;
    const totals = taskTotals(data?.Tasks ?? []);
    const filtered = taskFiltersActive(filters) || !!filter.task;
    const tableState: ManageTableState = tasks.isPending ? "loading" : !data ? "error" : rows.length === 0 ? "empty" : "ready";
    const modulesState: ManageTableState = tasks.isPending ? "loading" : !data ? "error" : data.Modules.length === 0 ? "empty" : "ready";
    const retry = () => void tasks.refetch();

    const status = <LiveStatus freshness={{kind: "polling", seconds: TASKS_POLL_SECONDS, failing: tasks.isError}} updatedAt={tasks.dataUpdatedAt} />;
    const actions = <>{status}<AnalyticsExportButton eventID={eventID} section="tasks" period={filter.period} disabled={!data} /></>;

    const toolbar = <TableToolbar table={table} specs={specs} searchLabel={t("manage.analytics.tasks.search")} />;

    return <AnalyticsPage title={t("manage.analytics.section.tasks.title")} description={t("manage.analytics.section.tasks.description")} actions={actions} filter={<AnalyticsFilterRow filters={filter} task />}>
        <AnalyticsStatGrid label={t("manage.analytics.tasks.stats.label")}>
            <AnalyticsStat label={t("manage.analytics.tasks.stat.tasks")} value={data ? number().format(totals.tasks) : "—"} note={data ? t("manage.analytics.tasks.stat.tasksNote", {solved: totals.solved}) : "\u00a0"} hint={tm("manage.analytics.tasks.stat.tasksHint")} />
            <AnalyticsStat label={t("manage.analytics.tasks.stat.hints")} value={data ? number().format(totals.hints) : "—"} hint={tm("manage.analytics.tasks.stat.hintsHint")} />
        </AnalyticsStatGrid>

        <ManageTable cards event={event} state={tableState} busy={tasks.isPlaceholderData}
            loadingLabel={t("manage.analytics.tasks.loading")} emptyMessage={filtered ? t("manage.analytics.tasks.emptyFiltered") : t("manage.analytics.tasks.empty")} emptyPicture={filtered ? "search" : "table"} onReset={filtered ? () => {table.reset(); if (filter.task) filter.setTask("");} : undefined} errorMessage={t("manage.analytics.tasks.loadFailed")} onRetry={retry} error={tasks.error}
            toolbar={toolbar}
            head={<tr>
                {head("task", t("manage.analytics.tasks.col.task"))}
                {head("difficulty", t("manage.analytics.tasks.col.difficulty"))}
                {head("attempts", t("manage.analytics.tasks.col.attempts"), true)}
                {head("tried", tm("manage.analytics.tasks.col.tried"), true)}
                {head("solves", t("manage.analytics.tasks.col.solves"), true)}
                {head("rate", t("manage.analytics.tasks.col.rate"), true)}
                {head("sinceStart", t("manage.analytics.tasks.col.sinceStart"), true)}
                {head("sinceOpen", t("manage.analytics.tasks.col.sinceOpen"), true)}
                {head("firstBlood", t("manage.analytics.tasks.col.firstBlood"))}
                {head("hints", t("manage.analytics.tasks.col.hints"), true)}
            </tr>}
            footer={<div className="event-manage-table__footer"><div className="event-manage-table__meta"><span>{t("manage.table.total", {count: rows.length})}</span></div></div>}>
            <tbody>{rows.map(row => <tr key={row.ChallengeID} className="is-clickable" onClick={() => setOpenID(row.ChallengeID)}>
                <td><button className="event-analytics-tasks__name" type="button" onClick={() => setOpenID(row.ChallengeID)}>
                    <span data-overflow-tip={row.Name}>{row.Name}</span><small>{`${row.ModuleName} · `}{t("manage.analytics.tasks.points", {points: row.Points})}</small>
                </button></td>
                <td>{difficultyLabel(row.Difficulty)}</td>
                <td className="ib-num">{number().format(row.Attempts)}</td>
                <td className="ib-num">{number().format(row.TeamsTried)}</td>
                <td className="ib-num">{number().format(row.Solves)}</td>
                <td className="ib-num">{row.TeamsTried > 0 ? formatPercent(row.SolveRate) : "—"}</td>
                <td className="ib-num">{formatDuration(row.MedianSinceStartSeconds)}</td>
                <td className="ib-num">{formatDuration(row.MedianSinceOpenSeconds)}</td>
                <td>{row.FirstBloodTeam ? <span className="event-analytics-tasks__name"><span data-overflow-tip={row.FirstBloodTeam}>{row.FirstBloodTeam}</span>{row.FirstBloodAt && <small>{solveTime().format(new Date(row.FirstBloodAt))}</small>}</span> : <span className="event-analytics-tasks__dim">—</span>}</td>
                <td className="ib-num">{row.HintsOpened > 0 ? number().format(row.HintsOpened) : "—"}</td>
            </tr>)}</tbody>
        </ManageTable>

        <SectionBlock title={t("manage.analytics.tasks.modules.title")} subtitle={t("manage.analytics.tasks.modules.subtitle")} hint={tm("manage.analytics.tasks.modules.hint")}>
            <div className="event-analytics-tasks__table">
                <ManageTable cards event={event} state={modulesState} loadingLabel={t("manage.analytics.tasks.loading")} emptyMessage={t("manage.analytics.tasks.modules.empty")} emptyPicture="table" errorMessage={t("manage.analytics.tasks.loadFailed")} onRetry={retry} error={tasks.error}
                    head={<tr>
                        {moduleHead("module", t("manage.analytics.tasks.modules.col.module"), false)}
                        {moduleHead("tasks", t("manage.analytics.tasks.modules.col.tasks"))}
                        {moduleHead("attempts", t("manage.analytics.tasks.col.attempts"))}
                        {moduleHead("tried", tm("manage.analytics.tasks.modules.col.pairs"))}
                        {moduleHead("solves", t("manage.analytics.tasks.col.solves"))}
                        {moduleHead("rate", t("manage.analytics.tasks.col.rate"))}
                    </tr>}>
                    <tbody>{moduleRows.map(row => <tr key={row.ModuleID}>
                        <td>{row.ModuleName}</td>
                        <td className="ib-num">{number().format(row.Tasks)}</td>
                        <td className="ib-num">{number().format(row.Attempts)}</td>
                        <td className="ib-num">{number().format(row.TeamsTried)}</td>
                        <td className="ib-num">{number().format(row.Solves)}</td>
                        <td className="ib-num">{row.TeamsTried > 0 ? formatPercent(row.SolveRate) : "—"}</td>
                    </tr>)}</tbody>
                </ManageTable>
            </div>
        </SectionBlock>

        <TaskDrawer eventID={eventID} challengeID={openID} period={filter.period} onClose={() => setOpenID(null)} />
    </AnalyticsPage>;
}
