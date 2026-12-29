"use client";

import {useEffect, useState} from "react";
import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import type {FilterDef} from "@ui/table/filters";
import {IndexTable} from "@ui/table/IndexTable";
import {localPage, matchChoice, type LocalSpec} from "@ui/table/localList";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";
import {getAnalyticsTasks, type AnalyticsTaskRow} from "@/api/manageAnalyticsTasks";
import {wholeEvent} from "@/api/manageAnalytics";
import {useAnalyticsFreshness} from "@/components/event/manage/analytics/useAnalyticsFreshness";
import {ExportMenu, saveList} from "@/components/event/manage/ExportMenu";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import {useManager} from "@/components/event/manage/ManagerShell";
import {NoModulesLink} from "@/components/event/manage/NoModulesLink";
import {tPlural} from "@/i18n/t";
import {useT} from "@/i18n/useT";
import {getLocale} from "@/utils/language";
import {useModeText} from "../modeText";
import {AnalyticsPage} from "../AnalyticsPage";
import {HelpButton} from "./SectionBlock";
import {TaskPanel} from "./TaskPanel";
import {difficultyLabel, formatDuration, moduleOptions, taskSortValue} from "./tasksModel";

// Polls a little slower than the server's 10 s report cache.
export const TASKS_POLL_SECONDS = 30;

const number = () => new Intl.NumberFormat(getLocale());

// What does not work or is too hard first: tried and solved by few, then the tasks nobody has tried.
const hardness = (row: AnalyticsTaskRow) => row.TeamsTried > 0 ? row.Solves / row.TeamsTried - row.TeamsTried / 1e6 : 2;

// «Завдання»: one row per task, beside it the block of the chosen one.
export function AnalyticsTasks() {
    const t = useT();
    const {teamMode, tm} = useModeText();
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const [openID, setOpenID] = useState<string | null>(null);
    const {over, read: freshness} = useAnalyticsFreshness(TASKS_POLL_SECONDS);
    const query = {queryKey: ["event-analytics-tasks", eventID], queryFn: () => getAnalyticsTasks(eventID, wholeEvent)};
    const tasks = useQuery({...query, ...freshness, placeholderData: keepPreviousData});
    const queryClient = useQueryClient();
    const modules = moduleOptions(tasks.data?.Modules ?? []).slice(1);
    const defs: FilterDef[] = [{key: "module", label: t("manage.analytics.tasks.filter.module"), type: "choice", ops: ["in"], options: modules}];
    const spec: LocalSpec<AnalyticsTaskRow> = {
        search: row => `${row.Name} ${row.ModuleName}`,
        sort: {
            order: hardness, task: row => row.Name, module: row => row.ModuleName, difficulty: row => taskSortValue(row, "difficulty") ?? -1,
            solves: hardness, wrong: row => row.Attempts - row.Correct, hints: row => row.HintsOpened, time: row => row.MedianSinceOpenSeconds ?? -1,
        },
        match: {module: (row, cond) => matchChoice([row.ModuleID], cond)},
    };
    const count = (value: number) => <span className="ib-num">{number().format(value)}</span>;
    const column = (key: string, width: number, cell: (row: AnalyticsTaskRow) => React.ReactNode, text: (row: AnalyticsTaskRow) => string, firstDesc = false): ColumnDef<AnalyticsTaskRow> => {
        const label = t(`manage.analytics.tasks.col.${key}`);
        return {key, label, sort: key, width, firstDesc, text, cell, help: <HelpButton label={label} hint={tm(`manage.analytics.tasks.col.${key}Hint`)} size={12} />};
    };
    const solved = (row: AnalyticsTaskRow) => row.TeamsTried > 0 ? tPlural(teamMode ? "manage.analytics.tasks.solvedOf" : "manage.analytics.tasks.solvedOfSolo", row.TeamsTried, {solved: row.Solves}) : "—";
    const columns: ColumnDef<AnalyticsTaskRow>[] = [
        column("task", 180, row => <button type="button" className="event-analytics-tasks__name" onClick={() => setOpenID(row.ChallengeID)}><span data-overflow-tip={row.Name}>{row.Name}</span></button>, row => row.Name),
        column("module", 160, row => row.ModuleName, row => row.ModuleName),
        column("difficulty", 140, row => difficultyLabel(row.Difficulty), row => difficultyLabel(row.Difficulty)),
        {...column("solves", 140, row => solved(row), solved), beside: true},
        column("wrong", 190, row => count(row.Attempts - row.Correct), row => String(row.Attempts - row.Correct), true),
        column("hints", 130, row => row.HintsOpened > 0 ? count(row.HintsOpened) : "—", row => String(row.HintsOpened), true),
        column("time", 180, row => formatDuration(row.MedianSinceOpenSeconds), row => formatDuration(row.MedianSinceOpenSeconds), true),
    ];
    const list = useIndexList<AnalyticsTaskRow>({
        table: "event.analytics.tasks", scope: eventID, columns, identity: "task", defs, defaultSort: {key: "order", dir: "asc"}, rowId: row => row.ChallengeID,
        fetch: async request => localPage((await queryClient.fetchQuery({...query, staleTime: 2000})).Tasks, request, spec),
    });
    const updated = tasks.dataUpdatedAt;
    const {reload} = list;
    useEffect(() => {if (updated) reload();}, [updated]); // eslint-disable-line react-hooks/exhaustive-deps
    const open = tasks.data?.Tasks.find(row => row.ChallengeID === openID);
    const actions = <>
        {!over && <LiveStatus freshness={{kind: "polling", seconds: TASKS_POLL_SECONDS, failing: tasks.isError}} updatedAt={updated} />}
        <ExportMenu disabled={list.total === 0} run={() => saveList(list, columns, "tasks")} />
    </>;

    return <AnalyticsPage table title={t("manage.analytics.section.tasks.title")} actions={actions}>
        <IndexTable<AnalyticsTaskRow> bare list={list} columns={columns} identity="task" title={t("manage.analytics.section.tasks.title")} rowId={row => row.ChallengeID} rowLabel={row => row.Name} defs={defs}
            searchLabel={t("manage.analytics.tasks.search")} emptyLabel={t("manage.analytics.tasks.emptyFiltered")} emptyInitialLabel={t("manage.analytics.tasks.empty")} errorLabel={t("manage.analytics.tasks.loadFailed")}
            emptyAction={<NoModulesLink eventID={eventID} canManage={canManage} />} actionsLabel={t("manage.analytics.tasks.col.task")}
            onRowClick={row => setOpenID(row.ChallengeID)} current={openID ?? undefined}
            details={open ? <TaskPanel key={open.ChallengeID} eventID={eventID} task={open} onClose={() => setOpenID(null)} /> : null} />
    </AnalyticsPage>;
}
