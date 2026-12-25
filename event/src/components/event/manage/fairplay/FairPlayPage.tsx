"use client";

import { useT } from "@/i18n/useT"
import {useRememberedState} from "@/utils/rememberedState";
import {useMemo, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {CASE_RULES, CASE_STATUSES, getCases, getReports, getTasks, type CaseItem, type CaseStatus, type Report} from "@/api/manageFairplay";
import {useManager} from "@/components/event/manage/ManagerShell";
import {isJuryView} from "@/components/event/manage/managerContext";
import {ManageTabs, manageTabID, manageTabPanelID} from "@/components/event/manage/ManageTabs";
import {AnalyticsIntegrity} from "@/components/event/manage/analytics/AnalyticsIntegrity";
import {useAnalyticsAccess} from "@/components/event/manage/analytics/useAnalyticsAccess";
import {showIntegrity} from "@/utils/origins";
import {ManageTable} from "@/components/event/manage/ManageTable";
import {EventSelect} from "@/components/ui/EventSelect";
import {CaseDialog} from "./CaseDialog";
import {ReportDialog, machinesLine} from "./ReportDialog";
import {levelLabel, outcomeLabel, ruleLabel, when} from "./fairplayModel";
import "./fairplay.css";

type Tab = "cases" | "signals";
const all = "all";

// «Чесна гра» in two tabs. «Випадки» is what needs a decision: the cases (facts about one or two teams, one decision
// with a reason) and the reports of the teams with their appeals. «Сигнали» is the automatic hints about solves, for a
// person to check; it has its own right and is not there for a juror who is no organiser.
export function FairPlayPage({initialTab, signalFilters}: {initialTab?: string; signalFilters?: {teamId?: string; challengeId?: string}}) {
    const t = useT()
    const {event, canManage, keys} = useManager();
    const eventID = event.EventID;
    // The decision is the jury's (event.verdicts.decide); an organiser with the sensitive level only reads the facts.
    const canDecide = keys ? keys.includes("event.verdicts.decide") : canManage;
    // A problem is answered with attempts.update, an appeal with the decision key; either of them opens a case from a report.
    const canProblem = keys ? keys.includes("event.attempts.update") : canManage;
    const access = useAnalyticsAccess(eventID, showIntegrity && !isJuryView(keys));
    const signals = showIntegrity && !isJuryView(keys) && !!access.data?.Sensitive && !!access.data.Sections;
    const [selected, setSelected] = useRememberedState<string>(`fairplay ${initialTab ?? ""}`, initialTab ?? "cases");
    // A link to the signals waits for the right instead of opening the other tab first.
    const tab: Tab = selected === "signals" && (signals || access.isLoading) ? "signals" : "cases";
    function change(value: Tab) {
        setSelected(value);
        window.history.replaceState(null, "", value === "signals" ? "/manage/fairplay?tab=signals" : "/manage/fairplay");
    }
    const [openCase, setOpenCase] = useState<string | null>(null);
    const [openReport, setOpenReport] = useState<Report | null>(null);
    // The names of the tasks come from the page's own route, so the jury needs no other part of the panel to read a case.
    const tasks = useQuery({queryKey: ["event-fairplay-tasks", eventID], queryFn: () => getTasks(eventID), refetchOnWindowFocus: false});
    const taskNames = useMemo(() => Object.fromEntries((tasks.data ?? []).map(item => [item.ID, item.Name])), [tasks.data]);
    return <div className="event-manage-settings event-fairplay-page">
        <header className="event-manage-heading"><div><h1>{t("manage.fairplay.title")}</h1></div></header>
        {(signals || tab === "signals") && <ManageTabs idPrefix="fairplay" label={t("manage.fairplay.title")} tabs={(["cases", "signals"] as const).map(value => ({value, label: t(`manage.fairplay.tab.${value}`)}))} value={tab} onChange={change} />}
        <div className="ib-tabpanel" role="tabpanel" id={manageTabPanelID("fairplay")} aria-labelledby={signals ? manageTabID("fairplay", tab) : undefined}>
            {tab === "signals" ? <AnalyticsIntegrity initialFilters={signalFilters} />
                : <div className="event-fairplay-page__lists"><CasesTab eventID={eventID} onOpen={setOpenCase} /><ReportsTab eventID={eventID} onOpen={setOpenReport} /></div>}
        </div>
        {openCase && <CaseDialog key={openCase} caseID={openCase} taskNames={taskNames} canDecide={canDecide} onClose={() => setOpenCase(null)} />}
        {openReport && <ReportDialog key={openReport.ID} report={openReport} taskNames={taskNames} canDecide={canDecide} canProblem={canProblem} onCase={id => {setOpenReport(null); setOpenCase(id);}} onClose={() => setOpenReport(null)} />}
    </div>;
}

function CasesTab({eventID, onOpen}: {eventID: string; onOpen: (id: string) => void}) {
    const t = useT()
    const {event} = useManager();
    const [status, setStatus] = useState<CaseStatus>("open");
    const [rule, setRule] = useState<string>(all);
    const query = useQuery({queryKey: ["event-fairplay-cases", eventID, status, rule], queryFn: () => getCases(eventID, {status, rule: rule === all ? null : rule}), retry: false, refetchOnWindowFocus: false, refetchInterval: 30000});
    const items = query.data ?? [];
    const state = query.isPending ? "loading" : query.isError && !query.data ? "error" : items.length === 0 ? "empty" : "ready";
    // The status buttons are views of the tab, not filters; only a chosen rule narrows one.
    const filtered = rule !== all;
    const teams = (item: CaseItem) => item.Teams.map(team => team.Name).join(" · ");
    return <ManageTable emptyPicture={filtered ? "search" : "table"} onReset={filtered ? () => setRule(all) : undefined} event={event} state={state} fit cards label={t("manage.fairplay.tab.cases")} loadingLabel={t("manage.fairplay.loading")} emptyMessage={t(filtered ? "manage.fairplay.casesNotFound" : status === "open" ? "manage.fairplay.emptyOpen" : "manage.fairplay.empty")} errorMessage={t("manage.fairplay.loadFailed")} onRetry={() => void query.refetch()} error={query.error}
        toolbar={<>
            <div className="ib-seg" role="group" aria-label={t("manage.fairplay.status")}>{CASE_STATUSES.map(item => <button key={item} type="button" aria-pressed={status === item} onClick={() => setStatus(item)}>{t(`manage.fairplay.status.${item}`)}</button>)}</div>
            <EventSelect prefix={t("manage.fairplay.filter.rule")} ariaLabel={t("manage.fairplay.filter.rule")} value={rule} options={[{value: all, label: t("manage.fairplay.filter.all")}, ...CASE_RULES.map(value => ({value, label: ruleLabel(value)}))]} onValueChange={setRule} />
        </>}
        head={<tr><th scope="col">{t("manage.fairplay.col.case")}</th><th scope="col">{t("manage.fairplay.col.teams")}</th><th scope="col" className="ib-num">{t("manage.fairplay.col.facts")}</th><th scope="col">{t("manage.fairplay.col.opened")}</th>{status === "decided" && <th scope="col">{t("manage.fairplay.col.result")}</th>}</tr>}>
        <tbody>{items.map(item => <tr key={item.ID} className="is-clickable" tabIndex={0} onClick={() => onOpen(item.ID)} onKeyDown={key => {if (key.key === "Enter" || key.key === " ") {key.preventDefault(); onOpen(item.ID);}}} aria-label={`${ruleLabel(item.Rule)}: ${teams(item)}`}>
            <td><span className="event-manage-table__person"><strong>{ruleLabel(item.Rule)}</strong><small>{levelLabel(item.Level)}{item.Sequence > 1 ? ` · ${t("manage.fairplay.sequence", {number: item.Sequence})}` : ""}</small></span></td>
            <td>{teams(item)}</td><td className="ib-num">{item.FactCount}</td>
            <td className="event-manage-table__nowrap">{when(item.OpenedAt)}</td>
            {status === "decided" && <td>{outcomeLabel(item.Outcome)}</td>}
        </tr>)}</tbody>
    </ManageTable>;
}

function ReportsTab({eventID, onOpen}: {eventID: string; onOpen: (report: Report) => void}) {
    const t = useT()
    const {event} = useManager();
    const [kind, setKind] = useState<string>(all);
    const [status, setStatus] = useState<string>("open");
    const query = useQuery({queryKey: ["event-fairplay-reports", eventID, kind, status], queryFn: () => getReports(eventID, {kind: kind === all ? null : kind as "problem" | "appeal", status: status === all ? null : status as "open" | "answered"}), retry: false, refetchOnWindowFocus: false, refetchInterval: 30000});
    const items = query.data ?? [];
    const state = query.isPending ? "loading" : query.isError && !query.data ? "error" : items.length === 0 ? "empty" : "ready";
    const filtered = kind !== all;
    return <ManageTable emptyPicture={filtered ? "search" : "table"} onReset={filtered ? () => setKind(all) : undefined} event={event} state={state} fit cards label={t("manage.fairplay.tab.reports")} loadingLabel={t("manage.fairplay.loading")} emptyMessage={t(filtered ? "manage.fairplay.reportsNotFound" : "manage.fairplay.reportsEmpty")} errorMessage={t("manage.fairplay.loadFailed")} onRetry={() => void query.refetch()} error={query.error}
        toolbar={<>
            <h2 className="event-fairplay-page__title">{t("manage.fairplay.tab.reports")}</h2>
            <EventSelect prefix={t("manage.fairplay.filter.kind")} ariaLabel={t("manage.fairplay.filter.kind")} value={kind} options={[{value: all, label: t("manage.fairplay.filter.all")}, {value: "problem", label: t("manage.fairplay.kind.problem")}, {value: "appeal", label: t("manage.fairplay.kind.appeal")}]} onValueChange={setKind} />
            <div className="ib-seg" role="group" aria-label={t("manage.fairplay.status")}>{(["open", "answered", all] as const).map(item => <button key={item} type="button" aria-pressed={status === item} onClick={() => setStatus(item)}>{t(`manage.fairplay.reportStatus.${item}`)}</button>)}</div>
        </>}
        head={<tr><th scope="col">{t("manage.fairplay.col.team")}</th><th scope="col">{t("manage.fairplay.col.kind")}</th><th scope="col">{t("manage.fairplay.col.report")}</th><th scope="col">{t("manage.fairplay.col.opened")}</th></tr>}>
        <tbody>{items.map(item => <tr key={item.ID} className="is-clickable" tabIndex={0} onClick={() => onOpen(item)} onKeyDown={key => {if (key.key === "Enter" || key.key === " ") {key.preventDefault(); onOpen(item);}}} aria-label={`${item.TeamName}: ${t(item.Kind === "appeal" ? "manage.fairplay.kind.appeal" : "manage.fairplay.kind.problem")}`}>
            <td>{item.TeamName}</td>
            <td><span className="ib-tag ib-tag--sm">{t(item.Kind === "appeal" ? "manage.fairplay.kind.appeal" : "manage.fairplay.kind.problem")}</span></td>
            <td><span className="event-manage-table__person"><strong className="event-fairplay__clip">{item.Body || t("fairplay.textErased")}</strong>{machinesLine(item) && <small>{machinesLine(item)}</small>}</span></td>
            <td className="event-manage-table__nowrap">{when(item.CreatedAt)}</td>
        </tr>)}</tbody>
    </ManageTable>;
}
