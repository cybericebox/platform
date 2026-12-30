"use client";

import {downloadedToast} from "@/components/ui/feedback";
import {useSignal} from "@/utils/signals";
import {safetyPollMs} from "@/utils/participantSignals";
import {PageMenu} from "@ui/page/PageMenu";
import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useEffect, useMemo, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {apiErrorText} from "@/api/apiErrors";
import {isVersionConflict} from "@/api/versionConflict";
import {Download, ExternalLink, Radio, Snowflake} from "lucide-react";
import type {FilterDef} from "@ui/table/filters";
import {IndexTable} from "@ui/table/IndexTable";
import {localFacets, localPage, matchChoice, matchDate, matchNumber, type LocalSpec} from "@ui/table/localList";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";
import {downloadResultsCSV, getModeratorResults, getResultsSettings, resultsLiveURL, setResultsOpened, type ModeratorResults, type ModeratorResultsTeam} from "@/api/manageResults";
import {getManageLifecycle} from "@/api/manage";
import {useManager} from "@/components/event/manage/ManagerShell";
import {useCanExport, useExportGate} from "@/components/event/manage/managerContext";
import {ResultsTeamDetails} from "@/components/event/manage/ResultsTeamDetails";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {HiddenMark} from "@/components/event/manage/HiddenMark";
import Link from "next/link";
import {ResultsNotice} from "@/components/event/manage/ResultsNotice";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import {journalTime} from "@/components/event/manage/journalShared";
import {teamLabel} from "@/components/event/manage/resultsTable";
import {zoneLabel} from "@/components/ui/dateTimePicker";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventButton} from "@/components/ui/EventButton";
import {useEventStream} from "@/utils/eventStream";
import {clockLabel, freezeLeadMinutes} from "@/utils/resultsFreeze";
import {t} from "@/i18n/t";
import "@/components/event/manage/results.css";

const RESULTS_POLL_SECONDS = 30;
const number = () => new Intl.NumberFormat(getLocale());

const dayLabel = () => new Intl.DateTimeFormat(getLocale(), {day: "numeric", month: "long"});
const sameDay = (left: Date, right: Date) => left.toDateString() === right.toDateString();
// “at 21:05” today, “Oct 20 at 21:05” on another day.
const atLabel = (value: string, now: number) => sameDay(new Date(value), new Date(now))
    ? t("manage.results.freeze.at", {time: clockLabel(value)})
    : t("manage.results.freeze.atDate", {date: dayLabel().format(new Date(value)), time: clockLabel(value)});
const momentLabel = (value: string, now: number) => sameDay(new Date(value), new Date(now))
    ? clockLabel(value)
    : t("manage.results.freeze.moment", {date: dayLabel().format(new Date(value)), time: clockLabel(value)});

// `now` is the snapshot time, so the text follows the data, not the render.
function freezeStatus(freeze: ModeratorResults["Freeze"], now: number): string {
    const lead = freezeLeadMinutes(freeze);
    if (freeze.OpenedAt) return t("manage.results.freeze.opened", {when: atLabel(freeze.OpenedAt, now)});
    if (freeze.Active && freeze.FrozenAt) return t("manage.results.freeze.active", {time: momentLabel(freeze.FrozenAt, now)});
    if (freeze.FrozenAt) return lead === null ? t("manage.results.freeze.scheduled", {when: atLabel(freeze.FrozenAt, now)}) : t("manage.results.freeze.scheduledLead", {when: atLabel(freeze.FrozenAt, now), minutes: lead});
    return t("manage.results.freeze.noFinish");
}

function TeamName({team, onOpen}: {team: ModeratorResultsTeam; onOpen: () => void}) {
    const t = useT()
    return <span className="event-manage-table__person">
        <span className="event-results-table__title"><button type="button" className="event-results-table__name" aria-label={t("manage.results.detail.show", {name: teamLabel(team)})} onClick={onOpen}><strong>{teamLabel(team)}</strong></button>{team.Moderators ? <HiddenMark moderators /> : team.Hidden && <span className="ib-tag ib-tag--sm">{t("manage.results.hidden")}</span>}{!team.Admitted && <span className="ib-tag ib-tag--sm ib-tag--warn">{t("manage.results.notAdmitted")}</span>}</span>
        {team.Individual && (team.RealName !== team.Name || team.Pseudonym) && <small>{team.RealName}{team.Pseudonym ? ` · ${t("manage.results.pseudonym", {pseudonym: team.Pseudonym})}` : ""}</small>}
    </span>;
}

export default function ManageResultsPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const canExport = useCanExport();
    const gate = useExportGate();
    const eventID = event.EventID;
    const teamMode = event.Participation === 1;
    const queryClient = useQueryClient();
    const [busy, setBusy] = useState<"open" | "export" | null>(null);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [confirmError, setConfirmError] = useState("");
    const [openID, setOpenID] = useState<string | null>(null);
    const queryKey = ["event-management-moderator-results", eventID];
    const revision = queryClient.getQueryData<ModeratorResults>(queryKey)?.Revision;
    // Moderators are never frozen: the public stream only signals changes.
    const [aliveAt, setAliveAt] = useState(0);
    const stream = useEventStream({url: () => revision === undefined ? null : resultsLiveURL(eventID, revision), events: ["result-change"], resetEvents: ["snapshot-required"], onChange: () => void queryClient.invalidateQueries({queryKey}), onAlive: () => setAliveAt(Date.now()), enabled: revision !== undefined});
    const query = useQuery({queryKey, queryFn: () => getModeratorResults(eventID), refetchInterval: stream === "fallback" ? RESULTS_POLL_SECONDS * 1000 : false, refetchOnWindowFocus: false});
    const teams = query.data?.Teams ?? [];
    const runSignalled = useSignal(eventID, "run", true);
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false, refetchInterval: runSignalled ? safetyPollMs : 60000});
    const withHints = teams.some(team => team.Hints > 0);
    const who = teamMode ? t("manage.attempts.team") : t("manage.attempts.participant");
    const {offset} = zoneLabel();
    const read = async () => (await queryClient.fetchQuery({queryKey, queryFn: () => getModeratorResults(eventID), staleTime: 2000})).Teams;
    const statusOf = (team: ModeratorResultsTeam) => [...(team.Hidden || team.Moderators ? ["hidden"] : []), ...(!team.Admitted ? ["notAdmitted"] : []), ...(team.Rank !== null ? ["ranked"] : [])];
    const order = new Map<string, number>();
    const spec: LocalSpec<ModeratorResultsTeam> = {
        search: team => `${teamLabel(team)} ${team.RealName} ${team.Pseudonym ?? ""}`,
        // «Rank» keeps the server's order (by points): unranked teams stay where their points put them.
        sort: {rank: team => order.get(team.TeamID) ?? 0, name: teamLabel, points: team => team.Points, solved: team => team.Solved, last: team => team.LastSolveAt ?? "", hints: team => team.HintPoints},
        match: {
            status: (team, cond) => matchChoice(statusOf(team), cond),
            points: (team, cond) => matchNumber(team.Points, cond),
            solved: (team, cond) => matchNumber(team.Solved, cond),
            hints: (team, cond) => matchNumber(team.HintPoints, cond),
            last: (team, cond) => matchDate(team.LastSolveAt, cond),
            firstBlood: (team, cond) => team.Solves.some(solve => solve.FirstBlood) === (cond.v[0] === "true"),
        },
    };
    const defs = useMemo<FilterDef[]>(() => [
        {key: "status", label: t("manage.results.column.status"), type: "choice", options: [
            {value: "ranked", label: t("manage.results.status.ranked")},
            {value: "hidden", label: t("manage.results.hidden")},
            {value: "notAdmitted", label: t("manage.results.notAdmitted")},
        ]},
        {key: "points", label: t("manage.results.column.points"), type: "number", ops: ["gt", "gte", "lt", "eq"]},
        {key: "solved", label: t("manage.results.column.solved"), type: "number", ops: ["gt", "gte", "lt", "eq"]},
        {key: "last", label: t("manage.results.column.lastSolve"), type: "date"},
        ...(withHints ? [{key: "hints", label: t("manage.results.column.hints"), type: "number" as const, ops: ["gt" as const, "gte" as const, "lt" as const, "eq" as const]}] : []),
        {key: "firstBlood", label: t("manage.results.detail.firstBlood"), type: "boolean"},
    ], [t, withHints]);
    const columns: ColumnDef<ModeratorResultsTeam>[] = [
        {key: "rank", label: t("manage.results.column.rank"), sort: "rank", width: 90, cell: team => <span className="event-results-table__rank">{team.Rank ?? "—"}</span>},
        {key: "name", label: who, sort: "name", width: 360, beside: true, cell: team => <TeamName team={team} onOpen={() => setOpenID(team.TeamID)} />},
        {key: "points", label: t("manage.results.column.points"), sort: "points", width: 130, beside: true, firstDesc: true, cell: team => <span className="event-results-table__points">{number().format(team.Points)}</span>},
        {key: "solved", label: t("manage.results.column.solved"), sort: "solved", width: 150, firstDesc: true, cell: team => number().format(team.Solved)},
        {key: "last", label: t("manage.results.column.lastSolveAt", {offset}), sort: "last", width: 290, floor: 280, firstDesc: true, dim: true, cell: team => team.LastSolveAt ? <time dateTime={team.LastSolveAt}><span className="event-results-last">{t("manage.results.lastShort")} </span>{journalTime().format(new Date(team.LastSolveAt))}</time> : "—"},
        ...(withHints ? [{key: "hints", label: t("manage.results.column.hints"), sort: "hints", width: 180, firstDesc: true, cell: (team: ModeratorResultsTeam) => team.Hints > 0 ? <><span className="event-results-last">{t("manage.results.column.hints")}: </span>{team.HintPoints === 0 ? number().format(team.Hints) : t("manage.results.hintsValue", {count: team.Hints, points: number().format(team.HintPoints)})}</> : <span className="event-results-none">—</span>}] : []),
    ];
    const list = useIndexList<ModeratorResultsTeam>({
        table: "event.results", scope: eventID, columns, identity: "rank", defs, defaultSort: {key: "rank", dir: "asc"}, rowId: team => team.TeamID,
        fetch: async request => {
            const rows = await read();
            rows.forEach((team, index) => order.set(team.TeamID, index));
            return localPage(rows, request, spec);
        },
    });
    // A newer snapshot (the stream, the poll, an opened freeze) shows in the rows on screen.
    const updated = query.dataUpdatedAt;
    const {reload} = list;
    useEffect(() => {if (updated) reload();}, [updated]); // eslint-disable-line react-hooks/exhaustive-deps
    const shown = teams.find(team => team.TeamID === openID);

    async function toggleOpened(opened: boolean) {
        setBusy("open");
        setConfirmError("");
        try {
            await setResultsOpened(eventID, opened);
            await queryClient.invalidateQueries({queryKey});
            setConfirmOpen(false);
            toast.success(opened ? t("manage.results.freeze.openedToast") : t("manage.results.freeze.restoredToast"));
        } catch (failure) {
            // “Reveal results” fails inside its confirmation; “Restore” has no dialog.
            if (opened) setConfirmError(apiErrorText(failure, t("manage.results.freeze.toggleFailed")));
            else toastFailure(failure, t("manage.results.freeze.toggleFailed"));
            // Changed elsewhere: read the current version, so that the next press is checked against it.
            if (isVersionConflict(failure)) await getResultsSettings(eventID).catch(() => undefined);
        }
        finally {setBusy(null);}
    }

    async function exportCSV() {
        setBusy("export");
        try {await downloadResultsCSV(eventID); downloadedToast(t);}
        catch (failure) {toastFailure(failure, t("manage.results.exportFailed"));}
        finally {setBusy(null);}
    }

    const freeze = query.data?.Freeze;
    const generatedAt = query.data ? Date.parse(query.data.GeneratedAt) : 0;
    // The same source as the state in the menu; the freeze of an event without one has no finish time.
    const finished = lifecycle.data?.Status === "finished" || lifecycle.data?.Status === "withdrawn" || !!freeze?.FinishAt && Date.parse(freeze.FinishAt) <= generatedAt;
    const frozenForParticipants = !!freeze && freeze.Active && !freeze.OpenedAt;
    const participantsSee = !!query.data?.ParticipantsSee;
    // A normal state is silent: the bar is for a freeze participants read now, or one still to come or to restore.
    const freezeBar = participantsSee && !!freeze?.Enabled && (frozenForParticipants || !finished);
    return <div className="event-manage-settings event-manage-results ib-index event-table-bleed">
        <PageName>{t("manage.results.title")}</PageName>
        <PageAction>
            {/* A finished event has nothing live to tell; the stream still brings a late verdict. */}
            {!!query.data && !finished && <LiveStatus freshness={{kind: "stream", mode: stream, pollSeconds: RESULTS_POLL_SECONDS, failing: query.isError}} updatedAt={Math.max(query.dataUpdatedAt, aliveAt)} />}
            {busy === "export" && <EventButton className="ib-btn" type="button" disabled busy busyLabel={t("ui.busy.exporting")}>{t("ui.pageMenu.export")}</EventButton>}
            <PageMenu label={t("manage.violations.more")} items={[
                {key: "live", label: t("manage.results.openLive"), icon: ExternalLink, href: "/live", external: true},
                ...(canExport ? [{key: "export", label: t("ui.pageMenu.export"), icon: Download, disabled: busy === "export", onSelect: gate(() => void exportCSV())}] : []),
            ]} />
        </PageAction>
        {freeze && freezeBar && <div className={`event-manage-notice event-results-freeze${frozenForParticipants ? " is-frozen" : ""}`} role="status" aria-label={t("manage.results.freeze.label")}>
            {frozenForParticipants ? <Snowflake size={18} aria-hidden="true" /> : <Radio size={18} aria-hidden="true" />}
            <span className="event-results-freeze__text"><strong>{frozenForParticipants ? t("manage.results.view.frozen") : t("manage.results.view.live")}</strong> {freezeStatus(freeze, generatedAt)}{canManage && !freeze.FrozenAt && !freeze.OpenedAt && <> <Link className="ib-link" href="/manage/schedule">{t("manage.link.finishTime")}</Link></>}</span>
            {canManage && freeze.Enabled && !finished && freeze.FrozenAt && freeze.OpenedAt
                && <EventButton className="ib-btn ib-btn--sm" type="button" disabled={busy === "open"} busy={busy === "open"} busyLabel={t("common.busy.returning")} onClick={() => void toggleOpened(false)}>{t("manage.results.freeze.restore")}</EventButton>}
            {canManage && frozenForParticipants
                && <button className="ib-btn ib-btn--sm ib-btn--primary" type="button" onClick={() => {setConfirmError(""); setConfirmOpen(true);}}>{t("manage.results.freeze.open")}</button>}
        </div>}
        {/* While frozen the freeze bar has the next step; the notice appears once the results are opened. */}
        {finished && canManage && !(participantsSee && frozenForParticipants) && <ResultsNotice eventID={eventID} hidden={!participantsSee} />}
        <ConfirmDialog open={confirmOpen} onCancel={() => setConfirmOpen(false)} busy={busy === "open"} busyLabel={t("common.busy.opening")} error={confirmError}
            title={t("manage.results.freeze.confirmTitle")} description={t("manage.results.freeze.confirmBody")}
            confirmLabel={t("manage.results.freeze.confirm")} onConfirm={() => void toggleOpened(true)} />
        <IndexTable<ModeratorResultsTeam> bare ownCards list={list} columns={columns} identity="rank" title={t("manage.results.title")} rowId={team => team.TeamID} rowLabel={teamLabel} defs={defs}
            facets={async (def, others) => localFacets(await read(), def, others, spec)}
            searchLabel={teamMode ? t("manage.results.searchTeams") : t("manage.results.searchParticipants")} emptyLabel={t("manage.results.emptyFiltered")} emptyInitialLabel={t("manage.results.empty")} errorLabel={t("manage.results.loadFailed")} actionsLabel={who}
            onRowClick={team => setOpenID(team.TeamID)} current={shown?.TeamID ?? null}
            details={shown ? <ResultsTeamDetails key={shown.TeamID} team={shown} onClose={() => setOpenID(null)} /> : null} />
    </div>;
}
