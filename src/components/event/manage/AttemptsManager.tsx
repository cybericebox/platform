"use client";

import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useEffect, useState, type FormEvent, type KeyboardEvent} from "react";
import {useDraftRouter as useRouter} from "@/components/event/manage/manualDraft";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import Link from "next/link";
import {Download, TriangleAlert} from "lucide-react";
import {annulManageSolve, AttemptsCursorError, attemptsLiveURL, decideManageAttempt, downloadAttemptsCSV, emptyAttemptFilters, getManageAttempts, type AttemptDecision, type AttemptFilters, type ManageAttempt} from "@/api/manageAttempts";
import {ManageApiError} from "@/api/manage";
import {ApiErrorCode} from "@/api/apiErrors";
import {EventSelect} from "@/components/ui/EventSelect";
import {zoneLabel} from "@/components/ui/dateTimePicker";
import {DialogModal} from "@/components/event/DialogModal";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {useEventStream, type StreamMode} from "@/utils/eventStream";
import {integrityPageHref} from "@/api/manageAnalyticsIntegrity";
import {attemptMarker, markerTooltip} from "./analytics/integrityModel";
import {useIntegrityFlags} from "./useIntegrityFlags";
import {useManager} from "./ManagerShell";
import {useCanExport} from "./managerContext";
import {ManageTable, ManageTablePagination, useCursorPages} from "./ManageTable";
import {HintUnlocksLog} from "./HintUnlocksLog";
import {QuestionCorrectionDialog} from "./corrections/QuestionCorrectionDialog";
import {LiveStatus, type DataFreshness} from "./LiveStatus";
import {journalFiltersFromParams, journalViews, type JournalFilterParams, type JournalView} from "./journalViews";
import {journalTime, PeriodFilters, useJournalOptions} from "./journalShared";
import {t} from "@/i18n/t";
import {EventButton} from "@/components/ui/EventButton";
import "./journal.css";
import {EventTooltip} from "@/components/ui/EventTooltip";

const all = "all";

const points = new Intl.NumberFormat("uk-UA");

function attemptStatus(attempt: ManageAttempt) {
    if (attempt.Decision === "accepted") return t("manage.attempts.status.acceptedManually");
    if (attempt.Decision === "rejected") return t("manage.attempts.status.rejectedManually");
    return attempt.Correct ? t("manage.attempts.status.correct") : t("manage.attempts.status.incorrect");
}

function ResultTag({attempt}: {attempt: ManageAttempt}) {
    return <span className={`ib-tag ib-tag--sm ${attempt.Correct ? "ib-tag--ok" : "ib-tag--danger"}`}>{attemptStatus(attempt)}</span>;
}

// “Attempts log”: solution attempts and opened hints, one view at a time.
export function AttemptsManager({initialView = "attempts", initialFilters = {}}: {initialView?: JournalView; initialFilters?: JournalFilterParams}) {
    const router = useRouter();
    const [view, setView] = useState<JournalView>(initialView);
    const {event} = useManager();
    const teamMode = event.Participation === 1;
    // The open view reports how its data stays fresh; the header shows it.
    const [status, setStatus] = useState<{freshness: DataFreshness; updatedAt: number} | null>(null);
    // One connection for the whole journal: it carries attempts and opened
    // hints, whichever view is open (the other view's list is marked stale).
    const queryClient = useQueryClient();
    const [aliveAt, setAliveAt] = useState(0);
    const stream = useEventStream({url: () => attemptsLiveURL(event.EventID), events: ["attempts-changed", "hints-changed"], onAlive: () => setAliveAt(Date.now()), enabled: true,
        onChange: () => {
            void queryClient.invalidateQueries({queryKey: ["event-manage-attempts", event.EventID]});
            void queryClient.invalidateQueries({queryKey: ["event-hint-unlocks", event.EventID]});
        }});
    const live: JournalLive = {stream, aliveAt};

    function switchView(next: JournalView) {
        setView(next);
        router.replace(`/manage/submissions?tab=${next}`, {scroll: false});
    }

    return <div className="event-manage-settings event-journal">
        <header className="event-manage-heading"><div><h1>{t("manage.journal.title")}</h1><p>{view === "hints" ? t("manage.journal.subtitleHints") : teamMode ? t("manage.attempts.subtitleTeams") : t("manage.attempts.subtitle")}</p></div>{status && <LiveStatus freshness={status.freshness} updatedAt={status.updatedAt} />}</header>
        <div className="ib-seg event-journal__views" role="group" aria-label={t("manage.journal.views")}>
            {journalViews.map(item => <button key={item} type="button" aria-pressed={view === item} onClick={() => switchView(item)}>{t(`manage.journal.view.${item}`)}</button>)}
        </div>
        {view === "attempts" ? <AttemptsLog live={live} onStatus={setStatus} initialFilters={initialFilters} /> : <HintUnlocksLog live={live} onStatus={setStatus} />}
    </div>;
}

// The warning icon of an attempt with signals to review: the correct attempt of
// a flagged solve, or a submission of another team's flag. Links to the
// integrity page on that team and task; the tooltip names the reasons only.
function IntegrityMarker({kinds, attempt}: {kinds: string[]; attempt: ManageAttempt}) {
    const text = markerTooltip(kinds);
    return <EventTooltip content={text}>{id => <Link className="event-journal__flag" href={integrityPageHref({TeamID: attempt.EventTeamID, ChallengeID: attempt.EventChallengeID})} aria-label={text} aria-describedby={id}
        onClick={click => click.stopPropagation()} onKeyDown={key => key.stopPropagation()}><TriangleAlert size={16} aria-hidden="true" /></Link>}</EventTooltip>;
}

function MarkerFor({flags, attempt}: {flags: ReturnType<typeof useIntegrityFlags>; attempt: ManageAttempt}) {
    const marker = attemptMarker(flags, attempt);
    return marker ? <IntegrityMarker kinds={marker.kinds} attempt={attempt} /> : null;
}

const ATTEMPTS_POLL_SECONDS = 10;

// The journal's one live connection, shared by both views.
export type JournalLive = {stream: StreamMode; aliveAt: number};

function AttemptsLog({live: {stream, aliveAt}, onStatus, initialFilters}: {live: JournalLive; onStatus: (status: {freshness: DataFreshness; updatedAt: number}) => void; initialFilters: JournalFilterParams}) {
    const {event, canManage} = useManager();
    const canExport = useCanExport();
    const eventID = event.EventID;
    const teamMode = event.Participation === 1;
    const queryClient = useQueryClient();
    const pages = useCursorPages();
    const options = useJournalOptions();
    const flags = useIntegrityFlags(eventID);
    const [selectedID, setSelectedID] = useSessionDraftState<string | null>("selected-attempt", null, {dirty: () => false});
    const [draft, setDraft] = useSessionDraftState<{id: string; decision: AttemptDecision; reason: string} | null>("attempt-decision", null);
    const [showExpected, setShowExpected] = useState(false);
    const [saving, setSaving] = useState(false);
    const [filters, setFilters] = useState<AttemptFilters>(() => ({...emptyAttemptFilters, ...journalFiltersFromParams(initialFilters)}));
    const [annul, setAnnul] = useSessionDraftState<{attempt: ManageAttempt; reason: string; error?: string} | null>("annul-attempt", null, {dirty: value => !!value?.reason.trim(), serialize: value => value && {attempt: value.attempt, reason: value.reason}});
    const [annulling, setAnnulling] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [correcting, setCorrecting] = useState(false);
    // Realtime: the stream says "changed", the page refetches; polling when SSE fails.
    const pageQuery = useQuery({queryKey: ["event-manage-attempts", eventID, filters, pages.cursor, pages.pageSize], queryFn: () => getManageAttempts(eventID, filters, pages.cursor, pages.pageSize), refetchOnWindowFocus: false, refetchInterval: stream === "fallback" ? ATTEMPTS_POLL_SECONDS * 1000 : false, placeholderData: previous => previous});
    const updatedAt = Math.max(pageQuery.dataUpdatedAt, aliveAt);
    const failing = pageQuery.isError;
    useEffect(() => {onStatus({freshness: {kind: "stream", mode: stream, pollSeconds: ATTEMPTS_POLL_SECONDS, failing}, updatedAt});}, [onStatus, stream, failing, updatedAt]);
    // A stale cursor is rejected by the server: go back to the first page.
    if (pageQuery.error instanceof AttemptsCursorError && pages.cursor !== null) pages.reset();
    const items = pageQuery.data?.Items ?? [];
    const selected = items.find(item => item.ID === selectedID) ?? null;
    const decision = draft && selected && draft.id === selected.ID ? draft.decision : selected?.Decision ?? "automatic";
    const reason = draft && selected && draft.id === selected.ID ? draft.reason : selected?.DecisionReason ?? "";
    const changed = !!selected && (decision !== selected.Decision || reason.trim() !== (selected.DecisionReason ?? "").trim());
    useDraftDirty("attempt-decision", changed || !!draft && !selected);
    const filtered = filters.teamID !== null || filters.participantID !== null || filters.challengeID !== null || filters.correct !== null || !!filters.from || !!filters.to;
    const {offset} = zoneLabel();
    const busy = pageQuery.isFetching && !!pageQuery.data;
    const state = pageQuery.isPending && !pageQuery.data ? "loading" : pageQuery.isError && !pageQuery.data ? "error" : items.length === 0 ? "empty" : "ready";
    const who = (attempt: ManageAttempt) => teamMode ? attempt.TeamName || t("manage.attempts.team") : attempt.ParticipantName || t("manage.attempts.participant");

    function open(attempt: ManageAttempt) {
        setSelectedID(attempt.ID);
        setDraft({id: attempt.ID, decision: attempt.Decision, reason: attempt.DecisionReason ?? ""});
        setShowExpected(false);
    }

    function close() {
        if (saving) return;
        setSelectedID(null);
        setDraft(null);
    }

    function rowKey(keyEvent: KeyboardEvent<HTMLTableRowElement>, attempt: ManageAttempt) {
        if (keyEvent.key !== "Enter" && keyEvent.key !== " ") return;
        keyEvent.preventDefault();
        open(attempt);
    }

    function changeFilters(patch: Partial<AttemptFilters>) {
        setFilters(current => ({...current, ...patch}));
        pages.reset();
    }

    async function save(submitEvent: FormEvent<HTMLFormElement>) {
        submitEvent.preventDefault();
        if (!selected || !changed || !reason.trim() || !canManage || saving) return;
        setSaving(true);
        try {
            await decideManageAttempt(eventID, selected.ID, decision, reason.trim());
            await queryClient.invalidateQueries({queryKey: ["event-manage-attempts", eventID]});
            setDraft(current => current === draft ? null : current);
            toast.success(t("manage.attempts.decisionSaved"));
        } catch (failure) {toastFailure(failure, t("manage.attempts.decisionSaveFailed"));}
        finally {setSaving(false);}
    }

    async function confirmAnnul() {
        if (!annul || !annul.reason.trim() || annulling) return;
        setAnnulling(true);
        try {
            const result = await annulManageSolve(eventID, annul.attempt.EventTeamID, annul.attempt.EventChallengeID, annul.reason.trim());
            await Promise.all([queryClient.invalidateQueries({queryKey: ["event-manage-attempts", eventID]}), queryClient.invalidateQueries({queryKey: ["event-management-moderator-results", eventID]})]);
            setAnnul(null);
            setDraft(null);
            toast.success(t("manage.attempts.annul.done", {count: result.Rejected}));
        } catch (error) {
            const message = error instanceof ManageApiError && error.code === ApiErrorCode.NothingToAnnul ? t("manage.attempts.annul.nothing") : t("manage.attempts.annul.failed");
            setAnnul(current => current && {...current, error: message});
        } finally {setAnnulling(false);}
    }

    async function exportCSV() {
        if (exporting) return;
        setExporting(true);
        try {await downloadAttemptsCSV(eventID, filters);}
        catch (failure) {toastFailure(failure, t("manage.attempts.exportFailed"));}
        finally {setExporting(false);}
    }

    const resultOptions: Array<{value: boolean | null; label: string}> = [{value: null, label: t("manage.attempts.filter.all")}, {value: true, label: t("manage.attempts.filter.correct")}, {value: false, label: t("manage.attempts.filter.incorrect")}];

    const toolbar = <>
        <EventSelect ariaLabel={teamMode ? t("manage.attempts.team") : t("manage.attempts.participant")} value={filters.teamID ?? all} options={options.teams} onValueChange={value => changeFilters({teamID: value === all ? null : value})} />
        {teamMode && <EventSelect ariaLabel={t("manage.attempts.participant")} value={filters.participantID ?? all} options={options.participants} onValueChange={value => changeFilters({participantID: value === all ? null : value})} />}
        <EventSelect ariaLabel={t("manage.attempts.challenge")} value={filters.challengeID ?? all} options={options.challenges} onValueChange={value => changeFilters({challengeID: value === all ? null : value})} />
        <div className="ib-seg" role="group" aria-label={t("manage.attempts.filter.result")}>
            {resultOptions.map(option => <button key={option.label} type="button" aria-pressed={filters.correct === option.value} onClick={() => changeFilters({correct: option.value})}>{option.label}</button>)}
        </div>
        <PeriodFilters from={filters.from} to={filters.to} onChange={changeFilters} />
        {filtered && <button className="ib-btn ib-btn--sm" type="button" onClick={() => changeFilters(emptyAttemptFilters)}>{t("manage.attempts.filter.reset")}</button>}
        <div className="event-journal__actions">
            {canManage && filters.challengeID && <button className="ib-btn ib-btn--sm" type="button" onClick={() => setCorrecting(true)}>{t("manage.corrections.open")}</button>}
            {canExport && <EventButton className="ib-btn ib-btn--sm" type="button" disabled={exporting} onClick={() => void exportCSV()} busy={exporting} busyLabel={t("common.busy.downloading")}><Download size={16} aria-hidden="true" /> {t("manage.attempts.export")}</EventButton>}
        </div>
    </>;

    return <>
        <ManageTable event={event} state={state} busy={busy} loadingLabel={t("manage.attempts.loading")} emptyMessage={filtered ? t("manage.attempts.emptyFiltered") : t("manage.attempts.empty")} errorMessage={t("manage.attempts.loadFailed")} onRetry={() => void pageQuery.refetch()} error={pageQuery.error}
            toolbar={toolbar}
            head={<tr>
                <th scope="col">{t("manage.attempts.col.time", {offset})}</th>
                <th scope="col">{teamMode ? t("manage.attempts.col.team") : t("manage.attempts.col.participant")}</th>
                <th scope="col">{t("manage.attempts.col.challenge")}</th>
                <th scope="col">{t("manage.attempts.col.result")}</th>
                <th scope="col" className="ib-num">{t("manage.attempts.col.points")}</th>
                <th scope="col" className="ib-num">{t("manage.attempts.col.attempts")}</th>
                {canManage && <th scope="col">{t("manage.attempts.col.answer")}</th>}
            </tr>}
            footer={<ManageTablePagination event={event} page={pages.page} pageSize={pages.pageSize} total={pageQuery.data?.Total ?? 0} hasNext={!!pageQuery.data?.NextCursor} busy={busy} onPrevious={pages.previous} onNext={() => pages.next(pageQuery.data?.NextCursor)} onPageSize={pages.setPageSize} />}>
            <tbody>{items.map(attempt => <tr key={attempt.ID} className="is-clickable" tabIndex={0} aria-label={t("manage.attempts.openAttempt", {challenge: attempt.ChallengeName || t("manage.attempts.challenge"), name: who(attempt)})} onClick={() => open(attempt)} onKeyDown={keyEvent => rowKey(keyEvent, attempt)}>
                <td className="event-manage-table__nowrap"><time dateTime={attempt.ReceivedAt}>{journalTime.format(new Date(attempt.ReceivedAt))}</time></td>
                <td><span className="event-manage-table__person"><strong>{who(attempt)}</strong>{teamMode && attempt.ParticipantName && <small>{attempt.ParticipantName}</small>}</span></td>
                <td>{attempt.ChallengeName || t("manage.attempts.challenge")}</td>
                <td><span className="event-journal__result"><ResultTag attempt={attempt} /><MarkerFor flags={flags} attempt={attempt} /></span></td>
                <td className="ib-num">{attempt.Points === null ? <span className="event-manage-table__dim">{t("manage.attempts.noPoints")}</span> : points.format(attempt.Points)}</td>
                <td className="ib-num">{attempt.AttemptsAllowed === null ? <span className="event-manage-table__dim">{t("manage.attempts.unlimited")}</span> : t("manage.attempts.usedOf", {used: attempt.AttemptsUsed, allowed: attempt.AttemptsAllowed})}</td>
                {canManage && <td><EventTooltip content={attempt.Answer} className="event-manage-table__answer-tip" truncated>{() => <code className="event-manage-table__answer event-journal__answer">{attempt.Answer}</code>}</EventTooltip></td>}
            </tr>)}</tbody>
        </ManageTable>
        {filters.challengeID && <QuestionCorrectionDialog eventID={eventID} challengeID={filters.challengeID} challengeName={options.challenges.find(item => item.value === filters.challengeID)?.label ?? ""} open={correcting} onClose={() => setCorrecting(false)} />}
        <DialogModal open={!!selected} onClose={close} size="md" title={selected ? selected.ChallengeName || t("manage.attempts.challenge") : t("manage.attempts.detail")}
            description={selected ? t("manage.attempts.detailMeta", {name: teamMode && selected.ParticipantName ? t("manage.attempts.teamWithRealName", {name: who(selected), realName: selected.ParticipantName}) : who(selected), time: journalTime.format(new Date(selected.ReceivedAt)), offset}) : undefined}>
            {selected && <div className="event-attempts-manager__detail">
                <dl className="event-attempts-manager__facts">
                    {selected.Answer !== null && <div><dt>{t("manage.attempts.answer")}</dt><dd><code>{selected.Answer}</code></dd></div>}
                    <div><dt>{t("manage.attempts.automaticCheck")}</dt><dd>{selected.AutomaticCorrect ? t("manage.attempts.right") : t("manage.attempts.wrong")}</dd></div>
                    <div><dt>{t("manage.attempts.currentResult")}</dt><dd><ResultTag attempt={selected} /></dd></div>
                    <div><dt>{t("manage.attempts.col.points")}</dt><dd>{selected.Points === null ? t("manage.attempts.noPoints") : points.format(selected.Points)}</dd></div>
                    <div><dt>{t("manage.attempts.col.attempts")}</dt><dd>{selected.AttemptsAllowed === null ? t("manage.attempts.unlimited") : t("manage.attempts.usedOf", {used: selected.AttemptsUsed, allowed: selected.AttemptsAllowed})}</dd></div>
                </dl>
                {selected.ExpectedFlag !== null && <div className="event-attempts-manager__expected"><button className="ib-btn ib-btn--sm" type="button" onClick={() => setShowExpected(value => !value)}>{showExpected ? t("manage.attempts.hideExpected") : t("manage.attempts.showExpected")}</button>{showExpected && <code>{selected.ExpectedFlag}</code>}</div>}
                {selected.DecisionReason && <p className="event-attempts-manager__reason"><strong>{t("manage.attempts.previousReason")}</strong> {selected.DecisionReason}</p>}
                {canManage && <form className="event-attempts-manager__review" onSubmit={save}>
                    <label className="event-manage-field">{t("manage.attempts.decision")}<EventSelect ariaLabel={t("manage.attempts.decisionLabel")} value={decision} options={[{value: "automatic", label: t("manage.attempts.automaticCheck")}, {value: "accepted", label: t("manage.attempts.accept")}, {value: "rejected", label: t("manage.attempts.reject")}]} onValueChange={value => setDraft({id: selected.ID, decision: value as AttemptDecision, reason: value === selected.Decision ? selected.DecisionReason ?? "" : ""})} /></label>
                    <label className="event-manage-field">{t("manage.attempts.reason")}<textarea className="event-manage-input" value={reason} onChange={changeEvent => setDraft({id: selected.ID, decision, reason: changeEvent.target.value})} placeholder={t("manage.attempts.reasonPlaceholder")} maxLength={1000} /></label>
                    <div className="event-manage-section__actions"><button className="ib-btn" type="button" disabled={saving} onClick={close}>{t("common.cancel")}</button><EventButton saveDirty={changed} className="ib-btn ib-btn--primary" type="submit" disabled={saving || !reason.trim()} busy={saving} busyLabel={t("common.busy.saving")}>{t("manage.attempts.saveDecision")}</EventButton></div>
                </form>}
                {canManage && selected.Correct && <div className="event-attempts-manager__annul"><div><strong>{t("manage.attempts.annul.title")}</strong><p>{teamMode ? t("manage.attempts.annul.hintTeam") : t("manage.attempts.annul.hintParticipant")}</p></div><button className="ib-btn ib-btn--danger" type="button" onClick={() => setAnnul({attempt: selected, reason: ""})}>{t("manage.attempts.annul.confirm")}</button></div>}
            </div>}
        </DialogModal>
        <ConfirmDialog open={!!annul} onCancel={() => setAnnul(null)} tone="danger" busy={annulling} busyLabel={t("common.busy.annulling")} disabled={!annul?.reason.trim()} error={annul?.error}
            title={t("manage.attempts.annul.dialogTitle")} description={annul ? t("manage.attempts.annul.description", {challenge: annul.attempt.ChallengeName || t("manage.attempts.challenge"), name: teamMode ? annul.attempt.TeamName : annul.attempt.ParticipantName}) : undefined}
            confirmLabel={t("manage.attempts.annul.confirm")} onConfirm={() => void confirmAnnul()}>
            <label className="event-manage-field">{t("manage.attempts.reason")}<textarea className="event-manage-input" value={annul?.reason ?? ""} onChange={changeEvent => setAnnul(current => current && {...current, reason: changeEvent.target.value})} placeholder={t("manage.attempts.annul.reasonPlaceholder")} maxLength={1000} disabled={annulling} required /></label>
        </ConfirmDialog>
    </>;
}
