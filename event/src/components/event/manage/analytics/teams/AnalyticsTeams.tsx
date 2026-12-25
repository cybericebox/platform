"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {Fragment, useState} from "react";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {ChevronDown, ChevronRight} from "lucide-react";
import {getAnalyticsInactive, getAnalyticsMatrix, type AnalyticsMatrix} from "@/api/manageAnalyticsTasks";
import {getAnalyticsStands, type StandStatus} from "@/api/manageAnalyticsStands";
import {getAnalyticsUsage} from "@/api/manageAnalyticsUsage";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageTable, type ManageTableState} from "@/components/event/manage/ManageTable";
import {SortHeader, TableToolbar} from "../../TableFilters";
import type {FilterSpec} from "../../tableFilterModel";
import {useTableState} from "../../useTableState";
import {AnalyticsChart} from "../AnalyticsChart";
import {AnalyticsExportButton} from "../AnalyticsExportButton";
import {AnalyticsFilterRow} from "../AnalyticsFilterRow";
import {formatCount, noValue} from "../analyticsFormat";
import {AnalyticsPage} from "../AnalyticsPage";
import {LastActivity} from "../../LastActivity";
import {useModeText} from "../modeText";
import {standsChartOption} from "../standsChart";
import {useAnalyticsFilters} from "../useAnalyticsFilters";
import {TeamDetail} from "./TeamDetail";
import {RECENT_MINUTES, selectTeams, teamRows, type TeamRow} from "./teamsModel";
import {StandsTiles, UsageTiles} from "./Tiles";
import "../analyticsStands.css";
import "./teams.css";

export const TEAMS_POLL_SECONDS = 15;

const number = () => new Intl.NumberFormat(getLocale());
const statuses: StandStatus[] = ["failed", "creating", "not_deployed", "ready", "removed"];
const statusTone: Record<StandStatus, string> = {ready: "ib-tag--ok", failed: "ib-tag--danger", creating: "ib-tag--warn", not_deployed: "", removed: ""};
const noMatrix: AnalyticsMatrix = {Tasks: [], Teams: [], Cells: [], Period: {From: "", To: ""}};

// «Команди» (in an individual event «Учасники»): the stands and the usage of the old pages, one row per team. The table
// comes first: on the day it is what one looks for; the totals follow.
export function AnalyticsTeams() {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const {teamMode, tm} = useModeText();
    const filter = useAnalyticsFilters();
    const [open, setOpen] = useState<string | null>(null);
    const {from, to} = filter.period;
    const poll = {refetchInterval: TEAMS_POLL_SECONDS * 1000, refetchOnWindowFocus: false, placeholderData: keepPreviousData} as const;
    const matrix = useQuery({queryKey: ["event-analytics-matrix", eventID, from, to], queryFn: () => getAnalyticsMatrix(eventID, filter.period), ...poll});
    const stands = useQuery({queryKey: ["event-analytics-stands", eventID, from, to], queryFn: () => getAnalyticsStands(eventID, filter.period), ...poll});
    const usage = useQuery({queryKey: ["event-analytics-usage", eventID, from, to], queryFn: () => getAnalyticsUsage(eventID, filter.period), ...poll});
    const inactive = useQuery({queryKey: ["event-analytics-inactive", eventID, RECENT_MINUTES], queryFn: () => getAnalyticsInactive(eventID, RECENT_MINUTES), ...poll});
    const infrastructure = !!stands.data?.Available;
    const specs: FilterSpec[] = infrastructure ? [{key: "status", param: "status", kind: "any", label: t("manage.analytics.teams.col.stand"), options: statuses.map(value => ({value, label: t(`manage.analytics.stands.status.${value}`)}))}] : [];
    const table = useTableState(specs, {key: "order", desc: false});
    const all = teamRows({matrix: matrix.data ?? noMatrix, stands: stands.data, users: usage.data?.Users, inactive: inactive.data, task: filter.task});
    const rows = selectTeams(all, filter.team, table.search, table.filters, table.sort);
    const state: ManageTableState = matrix.isPending ? "loading" : !matrix.data ? "error" : rows.length === 0 ? "empty" : "ready";
    const columns = 5 + (filter.task ? 1 : 0) + (infrastructure ? 2 : 0);
    const head = (column: string, label: string, numeric = false) => <SortHeader columnKey={column} label={label} numeric={numeric} sort={table.sort} onSort={table.setSort} />;

    const activity = (row: TeamRow) => row.recent ? t("manage.analytics.teams.recent", {minutes: RECENT_MINUTES})
        : row.never ? <span className="event-manage-table__dim">{t("manage.analytics.progress.inactive.never")}</span>
        : row.lastAt !== null ? <LastActivity at={new Date(row.lastAt).toISOString()} /> : <span className="event-manage-table__dim">{noValue}</span>;
    const actions = <>
        <LiveStatus freshness={{kind: "polling", seconds: TEAMS_POLL_SECONDS, failing: matrix.isError}} updatedAt={matrix.dataUpdatedAt} />
        {infrastructure && <AnalyticsExportButton eventID={eventID} section="stands" period={filter.period} label={t("manage.analytics.teams.exportStands")} />}
        {usage.data?.Available && !usage.data.PeopleHidden && <AnalyticsExportButton eventID={eventID} section="usage" period={filter.period} label={t("manage.analytics.teams.exportUsage")} />}
    </>;

    return <AnalyticsPage title={tm("manage.analytics.teams.title")} description={tm("manage.analytics.teams.description")} actions={actions} filter={<AnalyticsFilterRow filters={filter} team task />}>
        <ManageTable cards fit event={event} state={state} busy={matrix.isPlaceholderData} label={tm("manage.analytics.teams.title")}
            loadingLabel={t("manage.analytics.progress.loading")} errorMessage={t("manage.analytics.progress.loadFailed")} onRetry={() => void matrix.refetch()} error={matrix.error}
            emptyMessage={tm(all.length ? "manage.analytics.progress.matrix.emptyFiltered" : "manage.analytics.progress.scores.noTeams")} emptyPicture={all.length ? "search" : "table"} onReset={all.length ? table.reset : undefined}
            toolbar={<TableToolbar table={table} specs={specs} searchLabel={tm("manage.analytics.progress.matrix.search")} />}
            head={<tr>
                <th scope="col" className="event-manage-table__actions-col"><span className="sr-only">{t("manage.results.detail.toggleColumn")}</span></th>
                {head("name", tm("manage.analytics.progress.matrix.col.team"))}
                {head("points", t("manage.analytics.progress.matrix.col.points"), true)}
                {head("solved", t("manage.analytics.teams.col.solved"), true)}
                {filter.task && head("task", t("manage.attempts.challenge"))}
                {head("activity", t("manage.analytics.progress.inactive.col.last"))}
                {infrastructure && head("stand", t("manage.analytics.teams.col.stand"))}
                {infrastructure && head("failures", t("manage.analytics.stands.col.failures"), true)}
            </tr>}>
            <tbody>{rows.map(row => {
                const expanded = open === row.id;
                const Chevron = expanded ? ChevronDown : ChevronRight;
                return <Fragment key={row.id}>
                    <tr>
                        <td><button className="ib-icon-btn ib-icon-btn--sm" type="button" aria-expanded={expanded} aria-label={t("manage.analytics.usage.toggle", {name: row.name})} onClick={() => setOpen(expanded ? null : row.id)}><Chevron size={16} aria-hidden="true" /></button></td>
                        <td><strong>{row.name}</strong></td>
                        <td className="ib-num">{row.points === null ? noValue : number().format(row.points)}</td>
                        <td className="ib-num">{row.solved === null ? noValue : number().format(row.solved)}</td>
                        {filter.task && <td>{row.task === "untouched" || !row.task ? <span className="event-manage-table__dim">{t("manage.analytics.progress.matrix.untouched")}</span>
                            : <span className={`ib-tag ib-tag--sm ${row.task === "solved" ? "ib-tag--ok" : "ib-tag--warn"}`}>{t(`manage.analytics.teams.task.${row.task}`)}</span>}</td>}
                        <td className="event-manage-table__nowrap">{activity(row)}</td>
                        {infrastructure && <td>{row.stand ? <span className={`ib-tag ib-tag--sm ${statusTone[row.stand.Status]}`.trim()}>{t(`manage.analytics.stands.status.${row.stand.Status}`)}</span> : noValue}</td>}
                        {infrastructure && <td className="ib-num">{!row.stand || row.stand.FailureCount === 0 ? noValue : <>{formatCount(row.stand.FailureCount)}
                            {row.stand.Unresolved > 0 && <> <span className="ib-tag ib-tag--sm ib-tag--danger">{t("manage.analytics.stands.unresolved", {count: row.stand.Unresolved})}</span></>}</>}</td>}
                    </tr>
                    {expanded && <tr className="event-analytics-teams__row"><td colSpan={columns}><TeamDetail row={row} period={filter.period} infrastructure={infrastructure} /></td></tr>}
                </Fragment>;
            })}</tbody>
        </ManageTable>
        {usage.data?.Available && <UsageTiles usage={usage.data} />}
        {usage.data?.PeopleHidden && <p className="event-manage-notice" role="note">{t("manage.analytics.usage.peopleHidden")}</p>}
        {infrastructure && stands.data && <StandsTiles stands={stands.data} teamMode={teamMode} />}
        {infrastructure && stands.data && <section className="event-analytics__block" aria-label={t("manage.analytics.stands.chart.title")}>
            <div className="event-analytics__block-head"><h2>{t("manage.analytics.stands.chart.title")}</h2><p>{tm("manage.analytics.stands.chart.subtitle")}</p></div>
            <AnalyticsChart event={event} state={stands.data.Teams.some(item => item.DeploySeconds !== null) ? "ready" : "empty"} option={standsChartOption(stands.data)}
                emptyPicture="columns" ariaLabel={t("manage.analytics.stands.chart.title")} loadingLabel={t("manage.analytics.stands.loading")} errorMessage={t("manage.analytics.stands.loadFailed")}
                emptyMessage={t("manage.analytics.stands.chart.empty")} onRetry={() => void stands.refetch()} />
        </section>}
    </AnalyticsPage>;
}
