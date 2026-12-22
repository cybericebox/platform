"use client";

import {useState} from "react";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {getAnalyticsTasks} from "@/api/manageAnalyticsTasks";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import {getManageConfig} from "@/api/manage";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageTable, type ManageTableState, ManageTableSearch} from "@/components/event/manage/ManageTable";
import {SortHeader, TableToolbar} from "@/components/event/manage/TableFilters";
import {sortRows, type FilterSpec} from "@/components/event/manage/tableFilterModel";
import {useTableState} from "@/components/event/manage/useTableState";
import {t} from "@/i18n/t";
import {useModeText} from "../modeText";
import {AnalyticsExportButton} from "../AnalyticsExportButton";
import {AnalyticsPage} from "../AnalyticsPage";
import {AnalyticsFilterRow} from "../AnalyticsFilterRow";
import {AnalyticsStat, AnalyticsStatGrid} from "../AnalyticsStat";
import {useAnalyticsFilters} from "../useAnalyticsFilters";
import {HelpHead, SectionBlock} from "./SectionBlock";
import {TaskDrawer} from "./TaskDrawer";
import {
    allGroups, difficultyLabel, filterTasks, formatDuration, formatPercent, groupName, groupOptions,
    taskFiltersActive, taskSortValue, taskTotals, type TaskFilters,
} from "./tasksModel";
import "./tasks.css";

// Polls a little slower than the server's 10 s report cache.
export const TASKS_POLL_SECONDS = 30;

const number = new Intl.NumberFormat("uk-UA");
const solveTime = new Intl.DateTimeFormat("uk-UA", {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});

// “Task” (§6.3): the per-task table and the group summary; a click on a task opens its drawer.
export function AnalyticsTasks() {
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
    // Groups exist only on a board of tiles. Who may not read the settings of the event gets the list view: no groups.
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false, retry: false});
    const tiles = config.data?.BoardView === "tiles";
    // The first option of each list is “all of them”, which a filter does not need.
    const specs: FilterSpec[] = tiles ? [
        {key: "group", param: "group", kind: "one", label: t("manage.analytics.tasks.filter.group"), options: groupOptions(data?.Groups ?? []).slice(1)},
    ] : [];
    const table = useTableState(specs, {key: "order", desc: false});
    const groups = useTableState([], {key: "order", desc: false}, {prefix: "groups."});
    const filters: TaskFilters = {search: table.search, group: tiles ? table.drafts.group?.values?.[0] ?? allGroups : allGroups};
    const rows = sortRows(filterTasks(data?.Tasks ?? [], filters).filter(row => !filter.task || row.ChallengeID === filter.task), table.sort, taskSortValue);
    const groupRows = sortRows(data?.Groups ?? [], groups.sort, (group, key) => key === "group" ? groupName(group) : key === "tasks" ? group.Tasks : key === "attempts" ? group.Attempts
        : key === "tried" ? group.TeamsTried : key === "solves" ? group.Solves : key === "rate" ? group.TeamsTried > 0 ? group.SolveRate : null : null);
    const head = (column: string, label: string, numeric = false) => <HelpHead column={column} label={label} numeric={numeric} hint={tm(`manage.analytics.tasks.col.${column}Hint`)} sort={table.sort} onSort={table.setSort} />;
    const groupHead = (column: string, label: string, numeric = true) => <SortHeader columnKey={column} label={label} numeric={numeric} sort={groups.sort} onSort={groups.setSort} />;
    const totals = taskTotals(data?.Tasks ?? []);
    const filtered = taskFiltersActive(filters) || !!filter.task;
    const tableState: ManageTableState = tasks.isPending ? "loading" : !data ? "error" : rows.length === 0 ? "empty" : "ready";
    const groupsState: ManageTableState = tasks.isPending ? "loading" : !data ? "error" : data.Groups.length === 0 ? "empty" : "ready";
    const retry = () => void tasks.refetch();

    const status = <LiveStatus freshness={{kind: "polling", seconds: TASKS_POLL_SECONDS, failing: tasks.isError}} updatedAt={tasks.dataUpdatedAt} />;
    const actions = <>{status}<AnalyticsExportButton eventID={eventID} section="tasks" period={filter.period} disabled={!data} /></>;

    // The only filter is the group: without groups there is the search alone.
    const toolbar = tiles ? <TableToolbar table={table} specs={specs} searchLabel={t("manage.analytics.tasks.search")} />
        : <ManageTableSearch value={table.search} onChange={table.setSearch} label={t("manage.analytics.tasks.search")} />;

    return <AnalyticsPage title={t("manage.analytics.section.tasks.title")} description={t("manage.analytics.section.tasks.description")} actions={actions} filter={<AnalyticsFilterRow filters={filter} task />}>
        <AnalyticsStatGrid label={t("manage.analytics.tasks.stats.label")}>
            <AnalyticsStat label={t("manage.analytics.tasks.stat.tasks")} value={data ? number.format(totals.tasks) : "—"} note={data ? t("manage.analytics.tasks.stat.tasksNote", {solved: totals.solved}) : undefined} hint={tm("manage.analytics.tasks.stat.tasksHint")} />
            <AnalyticsStat label={t("manage.analytics.tasks.stat.hints")} value={data ? number.format(totals.hints) : "—"} hint={tm("manage.analytics.tasks.stat.hintsHint")} />
        </AnalyticsStatGrid>

        <ManageTable cards event={event} state={tableState} busy={tasks.isPlaceholderData}
            loadingLabel={t("manage.analytics.tasks.loading")} emptyMessage={filtered ? t("manage.analytics.tasks.emptyFiltered") : t("manage.analytics.tasks.empty")} errorMessage={t("manage.analytics.tasks.loadFailed")} onRetry={retry} error={tasks.error}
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
                    <span title={row.Name}>{row.Name}</span><small>{tiles && `${groupName(row)} · `}{t("manage.analytics.tasks.points", {points: row.Points})}</small>
                </button></td>
                <td>{difficultyLabel(row.Difficulty)}</td>
                <td className="ib-num">{number.format(row.Attempts)}</td>
                <td className="ib-num">{number.format(row.TeamsTried)}</td>
                <td className="ib-num">{number.format(row.Solves)}</td>
                <td className="ib-num">{row.TeamsTried > 0 ? formatPercent(row.SolveRate) : "—"}</td>
                <td className="ib-num">{formatDuration(row.MedianSinceStartSeconds)}</td>
                <td className="ib-num">{formatDuration(row.MedianSinceOpenSeconds)}</td>
                <td>{row.FirstBloodTeam ? <span className="event-analytics-tasks__name"><span title={row.FirstBloodTeam}>{row.FirstBloodTeam}</span>{row.FirstBloodAt && <small>{solveTime.format(new Date(row.FirstBloodAt))}</small>}</span> : <span className="event-analytics-tasks__dim">—</span>}</td>
                <td className="ib-num">{row.HintsOpened > 0 ? t("manage.analytics.tasks.hintsCell", {count: row.HintsOpened, points: row.HintPoints}) : "—"}</td>
            </tr>)}</tbody>
        </ManageTable>

        {tiles && <SectionBlock title={t("manage.analytics.tasks.groups.title")} subtitle={t("manage.analytics.tasks.groups.subtitle")} hint={tm("manage.analytics.tasks.groups.hint")}>
            <div className="event-analytics-tasks__table">
                <ManageTable cards event={event} state={groupsState} loadingLabel={t("manage.analytics.tasks.loading")} emptyMessage={t("manage.analytics.tasks.groups.empty")} errorMessage={t("manage.analytics.tasks.loadFailed")} onRetry={retry} error={tasks.error}
                    head={<tr>
                        {groupHead("group", t("manage.analytics.tasks.groups.col.group"), false)}
                        {groupHead("tasks", t("manage.analytics.tasks.groups.col.tasks"))}
                        {groupHead("attempts", t("manage.analytics.tasks.col.attempts"))}
                        {groupHead("tried", tm("manage.analytics.tasks.groups.col.pairs"))}
                        {groupHead("solves", t("manage.analytics.tasks.col.solves"))}
                        {groupHead("rate", t("manage.analytics.tasks.col.rate"))}
                    </tr>}>
                    <tbody>{groupRows.map(group => <tr key={group.GroupID}>
                        <td>{groupName(group)}</td>
                        <td className="ib-num">{number.format(group.Tasks)}</td>
                        <td className="ib-num">{number.format(group.Attempts)}</td>
                        <td className="ib-num">{number.format(group.TeamsTried)}</td>
                        <td className="ib-num">{number.format(group.Solves)}</td>
                        <td className="ib-num">{group.TeamsTried > 0 ? formatPercent(group.SolveRate) : "—"}</td>
                    </tr>)}</tbody>
                </ManageTable>
            </div>
        </SectionBlock>}

        <TaskDrawer eventID={eventID} challengeID={openID} period={filter.period} groups={tiles} onClose={() => setOpenID(null)} />
    </AnalyticsPage>;
}
