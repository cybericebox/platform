"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useState} from "react";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {getAnalyticsInactive, inactiveExportPath} from "@/api/manageAnalyticsTasks";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageTable, type ManageTableState} from "@/components/event/manage/ManageTable";
import {SortHeader} from "@/components/event/manage/TableFilters";
import {sortRows} from "@/components/event/manage/tableFilterModel";
import {useTableState} from "@/components/event/manage/useTableState";
import {EventSelect} from "@/components/ui/EventSelect";
import {useModeText} from "../modeText";
import {CsvButton} from "../progress/CsvButton";
import {DEFAULT_INACTIVE_MINUTES, INACTIVE_OPTIONS, inactiveMinutesLabel} from "../progress/progressModel";
import {HelpButton, SectionBlock} from "../tasks/SectionBlock";
import {formatDuration} from "../tasks/tasksModel";
import {PROGRESS_POLL_SECONDS} from "./ScoreBlock";
import "../tasks/tasks.css";

const number = () => new Intl.NumberFormat(getLocale());
const stamp = () => new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});

// Who has been doing nothing for longer than the threshold while the event runs.
export function InactiveBlock({team}: {team: string | null}) {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const {tm} = useModeText();
    const [minutes, setMinutes] = useState<number>(DEFAULT_INACTIVE_MINUTES);
    const idleTable = useTableState([], {key: "order", desc: false}, {prefix: "idle."});
    const inactive = useQuery({queryKey: ["event-analytics-inactive", eventID, minutes], queryFn: () => getAnalyticsInactive(eventID, minutes),
        refetchInterval: PROGRESS_POLL_SECONDS * 1000, refetchOnWindowFocus: false, placeholderData: keepPreviousData});
    const idle = inactive.data;
    const idleRows = sortRows((idle?.Teams ?? []).filter(item => !team || item.TeamID === team), idleTable.sort, (item, key) => key === "team" ? item.Name : key === "points" ? item.Points
        : key === "last" ? item.LastActivityAt ? Date.parse(item.LastActivityAt) : null : key === "idle" ? item.IdleMinutes : null);
    const idleHead = (column: string, label: string, numeric = false) => <SortHeader columnKey={column} label={label} numeric={numeric} sort={idleTable.sort} onSort={idleTable.setSort} />;
    const idleState: ManageTableState = inactive.isPending ? "loading" : !idle ? "error" : idleRows.length === 0 ? "empty" : "ready";
    const idleEmpty = idle && !idle.Running ? t("manage.analytics.progress.inactive.notStarted") : tm("manage.analytics.progress.inactive.none", {threshold: inactiveMinutesLabel(minutes)});
    return <SectionBlock title={tm("manage.analytics.progress.inactive.title")} subtitle={tm("manage.analytics.progress.inactive.subtitle")} hint={tm("manage.analytics.progress.inactive.hint")}
        actions={<>
            <span className="event-analytics-tasks__inactive-controls">{t("manage.analytics.progress.inactive.threshold")}
                <EventSelect ariaLabel={t("manage.analytics.progress.inactive.threshold")} value={String(minutes)} options={INACTIVE_OPTIONS.map(value => ({value: String(value), label: inactiveMinutesLabel(value)}))} onValueChange={value => setMinutes(Number(value))} />
                <HelpButton label={t("manage.analytics.progress.inactive.threshold")} hint={tm("manage.analytics.progress.inactive.thresholdHint")} />
            </span>
            <CsvButton eventID={eventID} path={inactiveExportPath(minutes)} name="analytics-progress-inactive" disabled={!idle} />
        </>}>
        <div className="event-analytics-tasks__table">
            <ManageTable emptyPicture="table" cards event={event} state={idleState} busy={inactive.isPlaceholderData} loadingLabel={t("manage.analytics.progress.loading")} emptyMessage={idleEmpty} errorMessage={t("manage.analytics.progress.loadFailed")} onRetry={() => void inactive.refetch()} error={inactive.error}
                head={<tr>
                    {idleHead("team", tm("manage.analytics.progress.matrix.col.team"))}
                    {idleHead("points", t("manage.analytics.progress.matrix.col.points"), true)}
                    {idleHead("last", t("manage.analytics.progress.inactive.col.last"))}
                    {idleHead("idle", t("manage.analytics.progress.inactive.col.idle"), true)}
                </tr>}>
                <tbody>{idleRows.map(team => <tr key={team.TeamID}>
                    <td>{team.Name}</td>
                    <td className="ib-num">{number().format(team.Points)}</td>
                    <td className="event-manage-table__nowrap">{team.LastActivityAt ? <time dateTime={team.LastActivityAt}>{stamp().format(new Date(team.LastActivityAt))}</time> : <span className="event-analytics-tasks__dim">{t("manage.analytics.progress.inactive.never")}</span>}</td>
                    <td className="ib-num">{formatDuration(team.IdleMinutes * 60)}</td>
                </tr>)}</tbody>
            </ManageTable>
        </div>
    </SectionBlock>;
}
