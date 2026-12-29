"use client";

import {useT} from "@/i18n/useT"
import {useMemo, useState} from "react";
import {Plus} from "lucide-react";
import {useQuery} from "@tanstack/react-query";
import type {FilterDef} from "@ui/table/filters";
import {IndexTable} from "@ui/table/IndexTable";
import type {ColumnDef, ListQuery} from "@ui/table/useIndexList";
import {REPORT_KINDS, getCasesPage, getReportsPage, getTasks, type CaseTask, type CaseItem, type PageQuery, type Report} from "@/api/manageFairplay";
import {useManager} from "@/components/event/manage/ManagerShell";
import {isJuryView} from "@/components/event/manage/managerContext";
import {useServedList} from "@/components/event/manage/useServedList";
import {AnalyticsPage} from "@/components/event/manage/analytics/AnalyticsPage";
import {ManageTabs, manageTabID, manageTabPanelID} from "@/components/event/manage/ManageTabs";
import {CaseDetails} from "./CaseDialog";
import {ReportDetails} from "./ReportDialog";
import {NewCaseDialog} from "./NewCaseDialog";
import {ExportMenu, saveList} from "@/components/event/manage/ExportMenu";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import {zoneLabel} from "@/components/ui/dateTimePicker";
import {caseNote, outcomeLabel, ruleLabel, subjectOf, when} from "./fairplayModel";
import "./fairplay.css";

const POLL = 30000;

// What the two pages need to read a case: the rights of the viewer and the names of the tasks. The names come from the
// page's own route, so the jury needs no other part of the panel to read a case.
function useFairPlay() {
    const {event, canManage, keys} = useManager();
    const eventID = event.EventID;
    // The decision is the jury's (event.verdicts.decide); an organiser with the sensitive level only reads the facts.
    const canDecide = keys ? keys.includes("event.verdicts.decide") : canManage;
    // A problem is answered with attempts.update, an appeal with the decision key; either of them opens a case from a report.
    const canProblem = keys ? keys.includes("event.attempts.update") : canManage;
    const tasks = useQuery({queryKey: ["event-fairplay-tasks", eventID], queryFn: () => getTasks(eventID), refetchOnWindowFocus: false});
    const taskNames = useMemo(() => Object.fromEntries((tasks.data ?? []).map(item => [item.ID, item.Name])), [tasks.data]);
    return {event, eventID, canDecide, canProblem, taskNames, tasks: tasks.data ?? [], jury: !!keys && isJuryView(keys)};
}

export type ViolationsTab = "new" | "done";
export type ViolationsFilters = {teamId?: string; caseID?: string};

// «Порушення»: the cases that wait for a decision and the decided ones, two tabs of one table.
// «Звернення» (reports) is a page of its own.
export function FairPlayPage({reports = false, tab, initialFilters}: {reports?: boolean; tab?: ViolationsTab; initialFilters?: ViolationsFilters}) {
    return reports ? <ReportsPage /> : <ViolationsPage tab={tab} initialFilters={initialFilters} />;
}

// The tab is named in the address, so a reload and a link keep it; the page itself is not drawn again.
function remember(tab: ViolationsTab) {
    const query = tab === "done" ? "?tab=done" : "";
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query}`);
}

function ViolationsPage({tab = "new", initialFilters}: {tab?: ViolationsTab; initialFilters?: ViolationsFilters}) {
    const t = useT();
    const {eventID, canDecide, taskNames, tasks} = useFairPlay();
    const [view, setView] = useState(tab);
    const show = (next: ViolationsTab) => {setView(next); remember(next);};
    const waiting = useQuery({queryKey: ["event-fairplay-cases", eventID, "waiting"], queryFn: () => getCasesPage(eventID, {page: 1, pageSize: 1, search: "", status: ["open"]}), refetchInterval: POLL, refetchOnWindowFocus: false});
    const tabs = <ManageTabs<ViolationsTab> idPrefix="violations" label={t("manage.violations.slices")} value={view} onChange={show}
        tabs={[{value: "new", label: t("manage.violations.new"), count: waiting.data?.Total || undefined}, {value: "done", label: t("manage.violations.done")}]} />;
    return <CasesView key={view} view={view} eventID={eventID} tabs={tabs} canDecide={canDecide} tasks={tasks} taskNames={taskNames} teamId={initialFilters?.teamId} caseID={initialFilters?.caseID} />;
}

// The table's request in the server's words. Without a sort of the person's own the server keeps its order: what waits
// for someone stands first.
function served({page, pageSize, search, sortBy, sortDir, bag}: ListQuery, sorts: readonly string[]): PageQuery {
    return {page, pageSize, search, ...(sorts.includes(sortBy) ? {sortBy, sortDir} : {}), status: bag.status?.v, rule: bag.rule?.v, kind: bag.kind?.v};
}

function CasesView({view, eventID, tabs, canDecide, tasks, taskNames, teamId, caseID}: {view: ViolationsTab; eventID: string; tabs: React.ReactNode; canDecide: boolean; tasks: CaseTask[]; taskNames: Record<string, string>; teamId?: string; caseID?: string}) {
    const t = useT();
    const [openCase, setOpenCase] = useState<string | null>(caseID ?? null);
    const [adding, setAdding] = useState(false);
    const team = (item: CaseItem) => subjectOf(item)?.Name ?? "";
    const what = (item: CaseItem) => ruleLabel(item.Rule);
    const task = (item: CaseItem) => item.ChallengeName || "—";
    const time = (item: CaseItem) => when(item.HappenedAt ?? item.OpenedAt);
    const result = (item: CaseItem) => outcomeLabel(item.Outcome);
    const columns: ColumnDef<CaseItem>[] = [
        {key: "team", label: t("manage.fairplay.col.team"), sort: "teams", width: 200, text: team, cell: item => <button className="event-fairplay__open" type="button" onClick={() => setOpenCase(item.ID)}><strong>{team(item)}</strong></button>},
        {key: "what", label: t("manage.fairplay.col.what"), beside: true, width: 460, text: item => [what(item), caseNote(item)].filter(Boolean).join(": "),
            cell: item => <span className="event-fairplay__what">{what(item)}{caseNote(item) && <span className="event-fairplay__note">{caseNote(item)}</span>}</span>},
        {key: "task", label: t("manage.fairplay.col.task"), width: 220, text: task, cell: task},
        {key: "when", label: t("manage.fairplay.col.when"), sort: "opened", firstDesc: true, width: 150, text: time, cell: time},
        ...(view === "done" ? [{key: "result", label: t("manage.fairplay.col.result"), phone: "end", width: 220, text: result, cell: result} satisfies ColumnDef<CaseItem>] : []),
    ];
    const status = [view === "done" ? "decided" : "open"];
    const list = useServedList<CaseItem>({queryKey: ["event-fairplay-cases", eventID, view], fetch: request => getCasesPage(eventID, {...served(request, ["teams", "opened"]), status, teamId}), refetchInterval: POLL, table: `event.fairplay.cases.${view}`, scope: eventID, columns, identity: "team", defs: [], rowId: row => row.ID});
    return <AnalyticsPage table title={t("manage.violations.title")} filter={tabs} actions={<><LiveStatus freshness={{kind: "polling", seconds: POLL / 1000, failing: !!list.error}} updatedAt={list.updatedAt} /><ExportMenu disabled={list.total === 0} run={() => saveList(list, columns, "violations")} />
        {canDecide && <button className="ib-btn ib-btn--primary" type="button" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" />{t("manage.fairplay.add")}</button>}</>}>
        <div className="event-fairplay__panel" role="tabpanel" id={manageTabPanelID("violations")} aria-labelledby={manageTabID("violations", view)}>
            <IndexTable<CaseItem> bare list={list} columns={columns} identity="team" title={t("manage.violations.title")} rowId={row => row.ID} rowLabel={row => `${team(row)}: ${what(row)}`} defs={[]}
                searchLabel={t("manage.fairplay.search.cases")} emptyLabel={t("manage.fairplay.casesNotFound")} emptyInitialLabel={t("manage.fairplay.empty")} errorLabel={t("manage.fairplay.loadFailed")} actionsLabel={t("manage.fairplay.col.case")}
                onRowClick={row => setOpenCase(row.ID)} current={openCase} details={openCase ? <CaseDetails key={openCase} caseID={openCase} taskNames={taskNames} canDecide={canDecide} onClose={() => setOpenCase(null)} /> : null} />
        </div>
        {adding && <NewCaseDialog tasks={tasks} onClose={() => setAdding(false)} onAdded={caseID => {setAdding(false); setOpenCase(caseID); list.reload();}} />}
    </AnalyticsPage>;
}

function ReportsPage() {
    const t = useT();
    const {eventID, canDecide, canProblem, taskNames} = useFairPlay();
    // One block at the right: a report, or the case opened from it.
    const [open, setOpen] = useState<{report: Report} | {caseID: string} | null>(null);
    const report = open && "report" in open ? open.report : null;
    const status = (row: Report) => t(`manage.fairplay.reportStatus.${row.Status}`);
    const kind = (row: Report) => t(`manage.fairplay.kind.${row.Kind}`);
    const task = (row: Report) => (row.ChallengeID && taskNames[row.ChallengeID]) || "—";
    const defs: FilterDef[] = [
        {key: "status", label: t("manage.fairplay.status"), type: "choice", ops: ["in"], uncounted: true, options: (["open", "answered"] as const).map(value => ({value, label: t(`manage.fairplay.reportStatus.${value}`)}))},
        {key: "kind", label: t("manage.fairplay.filter.kind"), type: "choice", ops: ["in"], uncounted: true, options: REPORT_KINDS.map(value => ({value, label: t(`manage.fairplay.kind.${value}`)}))},
    ];
    const show = (item: Report) => setOpen({report: item});
    const columns: ColumnDef<Report>[] = [
        {key: "team", label: t("manage.fairplay.col.team"), sort: "team", width: 200, text: item => item.TeamName, cell: item => <button className="event-fairplay__open" type="button" onClick={() => show(item)}><strong>{item.TeamName}</strong></button>},
        {key: "created", label: t("manage.attempts.col.time", {offset: zoneLabel().offset}), sort: "created", firstDesc: true, beside: true, width: 150, text: item => when(item.CreatedAt), cell: item => when(item.CreatedAt)},
        {key: "kind", label: t("manage.fairplay.col.kind"), width: 190, text: kind, cell: item => <span className="ib-tag ib-tag--sm">{kind(item)}</span>},
        {key: "task", label: t("manage.fairplay.col.task"), width: 180, text: task, cell: task},
        {key: "report", label: t("manage.fairplay.col.report"), width: 320, text: item => item.Body, cell: item => <button className="event-fairplay__open" type="button" onClick={() => show(item)}><span className="event-fairplay__clip">{item.Body}</span></button>},
        {key: "status", label: t("manage.fairplay.status"), width: 150, text: status, cell: item => <span className={`ib-tag ib-tag--sm ${item.Status === "open" ? "ib-tag--warn" : "ib-tag--ok"}`}>{status(item)}</span>},
    ];
    const list = useServedList<Report>({queryKey: ["event-fairplay-reports", eventID], fetch: request => getReportsPage(eventID, served(request, ["team", "created"])), refetchInterval: POLL, table: "event.fairplay.reports", scope: eventID, columns, identity: "team", defs, rowId: row => row.ID});
    const details = !open ? null : "caseID" in open
        ? <CaseDetails key={open.caseID} caseID={open.caseID} taskNames={taskNames} canDecide={canDecide} onClose={() => setOpen(null)} />
        : <ReportDetails key={open.report.ID} report={open.report} taskNames={taskNames} canDecide={canDecide} canProblem={canProblem} onCase={caseID => setOpen({caseID})} onClose={() => setOpen(null)} />;
    return <AnalyticsPage table title={t("manage.fairplay.tab.reports")} actions={<><LiveStatus freshness={{kind: "polling", seconds: POLL / 1000, failing: !!list.error}} updatedAt={list.updatedAt} /><ExportMenu disabled={list.total === 0} run={() => saveList(list, columns, "reports")} /></>}>
        <IndexTable<Report> bare list={list} columns={columns} identity="team" title={t("manage.fairplay.tab.reports")} rowId={row => row.ID} rowLabel={row => row.TeamName} defs={defs}
            searchLabel={t("manage.fairplay.search.reports")} emptyLabel={t("manage.fairplay.reportsNotFound")} emptyInitialLabel={t("manage.fairplay.reportsEmpty")} errorLabel={t("manage.fairplay.loadFailed")} actionsLabel={t("manage.fairplay.col.report")}
            onRowClick={show} current={report?.ID} details={details} />
    </AnalyticsPage>;
}
