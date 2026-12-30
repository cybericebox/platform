"use client";

import {HiddenMark} from "@/components/event/manage/HiddenMark";
import {useEffect, useState} from "react";
import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import type {FilterDef} from "@ui/table/filters";
import {IndexTable} from "@ui/table/IndexTable";
import {localPage, type LocalSpec} from "@ui/table/localList";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";
import {downloadManageCSV, csvFileName} from "@/api/csvDownload";
import {analyticsExportPath} from "@/api/manageAnalytics";
import {getAnalyticsTeams, type AnalyticsTeamRow} from "@/api/manageAnalyticsTeams";
import {useAnalyticsFreshness} from "@/components/event/manage/analytics/useAnalyticsFreshness";
import {ExportMenu} from "@/components/event/manage/ExportMenu";
import {LastActivity} from "@/components/event/manage/LastActivity";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import {useManager} from "@/components/event/manage/ManagerShell";
import {tPlural} from "@/i18n/t";
import {useT} from "@/i18n/useT";
import {getLocale} from "@/utils/language";
import {useModeText} from "../modeText";
import {AnalyticsPage} from "../AnalyticsPage";
import {HelpButton} from "../tasks/SectionBlock";
import {TeamPanel} from "./TeamPanel";
import "./teams.css";

export const TEAMS_POLL_SECONDS = 30;
const NO_DEFS: FilterDef[] = [];

const number = () => new Intl.NumberFormat(getLocale());
// The longest idle first; one that never did anything before all.
const idle = (row: AnalyticsTeamRow) => row.LastActionAt ? Date.parse(row.LastActionAt) : 0;

// «Команди» (in an individual event «Учасники»): who is stuck or has given up.
export function AnalyticsTeams() {
    const t = useT();
    const {teamMode, tm} = useModeText();
    const {event} = useManager();
    const eventID = event.EventID;
    const [openID, setOpenID] = useState<string | null>(null);
    const {over, read: freshness} = useAnalyticsFreshness(TEAMS_POLL_SECONDS);
    const query = {queryKey: ["event-analytics-teams", eventID], queryFn: () => getAnalyticsTeams(eventID)};
    const teams = useQuery({...query, ...freshness, placeholderData: keepPreviousData});
    const queryClient = useQueryClient();
    const spec: LocalSpec<AnalyticsTeamRow> = {
        search: row => row.Name,
        sort: {order: idle, name: row => row.Name, last: idle, solved: row => row.Solved, wrong: row => row.Wrong, hints: row => row.Hints},
    };
    const count = (value: number) => <span className="ib-num">{number().format(value)}</span>;
    const column = (key: string, width: number, cell: (row: AnalyticsTeamRow) => React.ReactNode, firstDesc = false): ColumnDef<AnalyticsTeamRow> => {
        const label = key === "name" ? tm("manage.analytics.progress.matrix.col.team") : t(`manage.analytics.teams.col.${key}`);
        return {key, label, sort: key, width, firstDesc, cell, help: <HelpButton label={label} hint={tm(`manage.analytics.teams.col.${key}Hint`)} size={12} />};
    };
    const solved = (row: AnalyticsTeamRow) => t("manage.analytics.teams.of", {solved: row.Solved, total: row.Tasks});
    const columns: ColumnDef<AnalyticsTeamRow>[] = [
        column("name", 320, row => <span className="event-analytics-teams__who"><button type="button" className="event-analytics-teams__name" onClick={() => setOpenID(row.TeamID)}><strong>{row.Name}</strong></button>{row.Hidden && <HiddenMark moderators={row.Moderators} />}</span>),
        column("last", 220, row => <LastActivity at={row.LastActionAt} />),
        {...column("solved", 180, solved, true), beside: true},
        column("wrong", 140, row => count(row.Wrong), true),
        column("hints", 140, row => row.Hints > 0 ? count(row.Hints) : "—", true),
    ];
    const list = useIndexList<AnalyticsTeamRow>({
        table: "event.analytics.teams", scope: eventID, columns, identity: "name", defs: NO_DEFS, defaultSort: {key: "order", dir: "asc"}, rowId: row => row.TeamID,
        fetch: async request => localPage((await queryClient.fetchQuery({...query, staleTime: 2000})).Teams, request, spec),
    });
    const updated = teams.dataUpdatedAt;
    const {reload} = list;
    useEffect(() => {if (updated) reload();}, [updated]); // eslint-disable-line react-hooks/exhaustive-deps
    const open = teams.data?.Teams.find(row => row.TeamID === openID);
    const meta = (row: AnalyticsTeamRow) => {
        const days = row.LastActionAt ? Math.floor((updated - Date.parse(row.LastActionAt)) / 86_400_000) : 0;
        return days > 0 ? `${solved(row)} · ${tPlural("manage.analytics.teams.idleDays", days)}` : solved(row);
    };
    const actions = <>
        {!over && <LiveStatus freshness={{kind: "polling", seconds: TEAMS_POLL_SECONDS, failing: teams.isError}} updatedAt={updated} />}
        <ExportMenu disabled={list.total === 0} run={() => downloadManageCSV(eventID, analyticsExportPath("teams"), csvFileName("analytics-teams"))} />
    </>;
    const title = t(teamMode ? "manage.analytics.teams.title" : "manage.analytics.teams.titleSolo");

    return <AnalyticsPage table title={title} actions={actions}>
        <IndexTable<AnalyticsTeamRow> bare list={list} columns={columns} identity="name" title={title} rowId={row => row.TeamID} rowLabel={row => row.Name} defs={NO_DEFS}
            searchLabel={tm("manage.analytics.teams.search")} emptyLabel={tm("manage.analytics.teams.emptyFiltered")} emptyInitialLabel={tm("manage.analytics.teams.empty")} errorLabel={t("manage.analytics.teams.loadFailed")} actionsLabel={tm("manage.analytics.progress.matrix.col.team")}
            onRowClick={row => setOpenID(row.TeamID)} current={openID ?? undefined}
            details={open ? <TeamPanel key={open.TeamID} eventID={eventID} team={open} meta={meta(open)} onClose={() => setOpenID(null)} /> : null} />
    </AnalyticsPage>;
}
