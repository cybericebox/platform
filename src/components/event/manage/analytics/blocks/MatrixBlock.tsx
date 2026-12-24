"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {analyticsExportPath, type AnalyticsPeriod} from "@/api/manageAnalytics";
import {getAnalyticsMatrix} from "@/api/manageAnalyticsTasks";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageTable, ManageTablePagination, ManageTableSearch, type ManageTableState} from "@/components/event/manage/ManageTable";
import {SortHeader} from "@/components/event/manage/TableFilters";
import {sortRows} from "@/components/event/manage/tableFilterModel";
import {useTableState} from "@/components/event/manage/useTableState";
import {useModeText} from "../modeText";
import {CsvButton} from "../progress/CsvButton";
import {filterMatrixTeams, matrixHasData, matrixIndex, matrixSortValue} from "../progress/progressModel";
import {SectionBlock} from "../tasks/SectionBlock";
import {PROGRESS_POLL_SECONDS} from "./ScoreBlock";
import "../tasks/tasks.css";

const number = () => new Intl.NumberFormat(getLocale());
const stamp = () => new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});
const cellTime = () => new Intl.DateTimeFormat(getLocale(), {hour: "2-digit", minute: "2-digit"});

// Who solved and who tried what: a row per team, a column per task, narrowed by the page's filters.
export function MatrixBlock({period, team, task}: {period: AnalyticsPeriod; team: string | null; task: string | null}) {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const {tm} = useModeText();
    const table = useTableState([], {key: "order", desc: false});
    const search = table.search;
    const matrix = useQuery({queryKey: ["event-analytics-matrix", eventID, period.from, period.to], queryFn: () => getAnalyticsMatrix(eventID, period),
        refetchInterval: PROGRESS_POLL_SECONDS * 1000, refetchOnWindowFocus: false, placeholderData: keepPreviousData});
    const matrixData = matrix.data;
    const tasks = (matrixData?.Tasks ?? []).filter(item => !task || item.ChallengeID === task);
    const cell = matrixData ? matrixIndex(matrixData) : undefined;
    const teams = matrixData && cell ? sortRows(filterMatrixTeams(matrixData.Teams, search).filter(item => !team || item.TeamID === team), table.sort, (item, key) => matrixSortValue(item, key, cell)) : [];
    const pages = Math.max(1, Math.ceil(teams.length / table.pageSize));
    const current = Math.min(table.page, pages);
    const pageTeams = teams.slice((current - 1) * table.pageSize, current * table.pageSize);
    const matrixHead = (column: string, label: string, numeric = false) => <SortHeader columnKey={column} label={label} numeric={numeric} sort={table.sort} onSort={table.setSort} />;
    const matrixState: ManageTableState = matrix.isPending ? "loading" : !matrixData ? "error" : !matrixHasData(matrixData) || teams.length === 0 ? "empty" : "ready";
    return <SectionBlock title={tm("manage.analytics.progress.matrix.title")} subtitle={t("manage.analytics.progress.matrix.subtitle")} hint={tm("manage.analytics.progress.matrix.hint")}
        actions={<CsvButton eventID={eventID} path={analyticsExportPath("progress/matrix", period)} name="analytics-progress-matrix" disabled={!matrixData} />}>
        <div className="event-analytics-tasks__table event-analytics-tasks__table--tall event-analytics-tasks__table--matrix">
            <ManageTable emptyPicture={search || team ? "search" : "table"} event={event} state={matrixState} busy={matrix.isPlaceholderData} loadingLabel={t("manage.analytics.progress.loading")} emptyMessage={search || team ? tm("manage.analytics.progress.matrix.emptyFiltered") : tm("manage.analytics.progress.matrix.empty")} errorMessage={t("manage.analytics.progress.loadFailed")} onRetry={() => void matrix.refetch()} error={matrix.error}
                toolbar={<>
                    <ManageTableSearch value={search} onChange={table.setSearch} label={tm("manage.analytics.progress.matrix.search")} />
                    <div className="event-analytics-tasks__legend" aria-label={t("manage.analytics.progress.matrix.legend")}>
                        <span><i className="event-analytics-tasks__cell event-analytics-tasks__cell--solved">12:30</i>{t("manage.analytics.progress.matrix.solved")}</span>
                        <span><i className="event-analytics-tasks__cell event-analytics-tasks__cell--tried">3</i>{t("manage.analytics.progress.matrix.tried")}</span>
                        <span><i className="event-analytics-tasks__cell event-analytics-tasks__cell--untouched">—</i>{t("manage.analytics.progress.matrix.untouched")}</span>
                    </div>
                </>}
                head={<tr>
                    {matrixHead("team", tm("manage.analytics.progress.matrix.col.team"))}
                    {matrixHead("points", t("manage.analytics.progress.matrix.col.points"), true)}
                    {tasks.map(task => <SortHeader key={task.ChallengeID} columnKey={`task.${task.ChallengeID}`} label={<span className="event-analytics-tasks__task-head" data-overflow-tip={task.Name}>{task.Name}</span>} sort={table.sort} onSort={table.setSort} />)}
                </tr>}
                footer={<ManageTablePagination event={event} page={current} pageSize={table.pageSize} total={teams.length} hasNext={current < pages} busy={matrix.isPlaceholderData} onPrevious={() => table.setPage(current - 1)} onNext={() => table.setPage(current + 1)} onPageSize={table.setPageSize} />}>
                <tbody>{pageTeams.map(team => <tr key={team.TeamID}>
                    <td>{team.Name}</td>
                    <td className="ib-num">{number().format(team.Points)}</td>
                    {tasks.map(task => {
                        const item = cell?.(team.TeamID, task.ChallengeID);
                        if (!item || item.kind === "untouched") return <td key={task.ChallengeID}><span className="event-analytics-tasks__cell event-analytics-tasks__cell--untouched">—</span></td>;
                        return <td key={task.ChallengeID}>{item.kind === "solved" && item.solvedAt
                            ? <time className="event-analytics-tasks__cell event-analytics-tasks__cell--solved" dateTime={item.solvedAt} role="img" aria-label={t("manage.analytics.progress.matrix.solvedTitle", {time: stamp().format(new Date(item.solvedAt)), attempts: item.attempts})} data-own-tip={t("manage.analytics.progress.matrix.solvedTitle", {time: stamp().format(new Date(item.solvedAt)), attempts: item.attempts})}>{cellTime().format(new Date(item.solvedAt))}</time>
                            : <span className="event-analytics-tasks__cell event-analytics-tasks__cell--tried" role="img" aria-label={t("manage.analytics.progress.matrix.triedTitle", {attempts: item.attempts})} data-own-tip={t("manage.analytics.progress.matrix.triedTitle", {attempts: item.attempts})}>{item.attempts}</span>}</td>;
                    })}
                </tr>)}</tbody>
            </ManageTable>
        </div>
    </SectionBlock>;
}
