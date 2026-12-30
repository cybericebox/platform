"use client";

import { useLang, useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useEffect, useState} from "react";
import {chosen, type FilterBag, type FilterDef} from "@ui/table/filters";
import {IndexTable} from "@ui/table/IndexTable";
import {useIndexList, type ColumnDef, type ListQuery} from "@ui/table/useIndexList";
import {journalQuery, useJournalDefs, useLinkedFilters} from "./journalTable";
import {useQueryClient} from "@tanstack/react-query";
import Link from "next/link";
import {TriangleAlert} from "lucide-react";
import {AttemptsCursorError, downloadAttemptsCSV, getManageAttempts, type AttemptFilters, type ManageAttempt} from "@/api/manageAttempts";
import {zoneLabel} from "@/components/ui/dateTimePicker";
import {PageAction, PageName} from "./PageLine";
import {type StreamMode} from "@/utils/eventStream";
import {useSignalStream} from "@/utils/signals";
import {integrityPageHref} from "@/api/manageAnalyticsIntegrity";
import {attemptMarker, markerTooltip} from "./analytics/integrityModel";
import {useIntegrityFlags} from "./useIntegrityFlags";
import {useManager} from "./ManagerShell";
import {HintUnlocksLog} from "./HintUnlocksLog";
import {AttemptDetails, SentAnswer} from "./AttemptDetails";
import {QuestionCorrectionDialog} from "./corrections/QuestionCorrectionDialog";
import {ExportMenu} from "./ExportMenu";
import {LiveStatus} from "./LiveStatus";
import {type JournalView} from "./journalViews";
import {journalTime} from "./journalShared";
import {t, tPlural} from "@/i18n/t";
import "./journal.css";
import {EventTooltip} from "@/components/ui/EventTooltip";

const points = () => new Intl.NumberFormat(getLocale());

function attemptStatus(attempt: ManageAttempt) {
    if (attempt.Decision === "accepted") return t("manage.attempts.status.acceptedManually");
    if (attempt.Decision === "rejected") return t("manage.attempts.status.rejectedManually");
    return attempt.Correct ? t("manage.attempts.status.correct") : t("manage.attempts.status.incorrect");
}

function ResultTag({attempt}: {attempt: ManageAttempt}) {
    useLang()
    return <span className={`ib-tag ib-tag--sm ${attempt.Correct ? "ib-tag--ok" : "ib-tag--danger"}`}>{attemptStatus(attempt)}</span>;
}

// «Спроби» and «Відкриті підказки»: two pages of the menu over one live connection.
export function AttemptsManager({view = "attempts"}: {view?: JournalView}) {
    const t = useT()
    const {event} = useManager();
    // One connection for the whole journal: it carries attempts and opened
    // hints, whichever view is open (the other view's list is marked stale).
    const queryClient = useQueryClient();
    const [changes, setChanges] = useState(0);
    const [openedAt] = useState(() => Date.now());
    const finished = !!event.FinishTime && Date.parse(event.FinishTime) <= openedAt;
    const changed = () => {
        setChanges(count => count + 1);
        void queryClient.invalidateQueries({queryKey: ["event-hint-unlocks", event.EventID]});
    };
    const attempts = useSignalStream(event.EventID, "attempts", changed);
    const hints = useSignalStream(event.EventID, "hints", changed);
    const live: JournalLive = {stream: attempts.mode, aliveAt: Math.max(attempts.aliveAt, hints.aliveAt), changes, finished};

    return <div className="event-manage-settings event-journal journal-full event-page-full event-attempts">
        <PageName>{t(view === "hints" ? "manage.nav.hints" : "manage.nav.submissions")}</PageName>
        {view === "attempts" ? <AttemptsLog live={live} /> : <HintUnlocksLog live={live} />}
    </div>;
}

// The warning icon of an attempt with signals to review: the correct attempt of
// a flagged solve, or a submission of another team's flag. Links to the
// integrity page on that team and task; the tooltip names the reasons only.
function IntegrityMarker({kinds, attempt}: {kinds: string[]; attempt: ManageAttempt}) {
    useLang()
    const text = markerTooltip(kinds, useManager().event.Participation === 1);
    return <EventTooltip content={text}>{id => <Link className="event-journal__flag" href={integrityPageHref({TeamID: attempt.EventTeamID, ChallengeID: attempt.EventChallengeID})} aria-label={text} aria-describedby={id}
        onClick={click => click.stopPropagation()} onKeyDown={key => key.stopPropagation()}><TriangleAlert size={16} aria-hidden="true" /></Link>}</EventTooltip>;
}

function MarkerFor({flags, attempt}: {flags: ReturnType<typeof useIntegrityFlags>; attempt: ManageAttempt}) {
    const marker = attemptMarker(flags, attempt);
    return marker ? <IntegrityMarker kinds={marker.kinds} attempt={attempt} /> : null;
}

const ATTEMPTS_POLL_SECONDS = 10;
const clock = () => Date.now();

// The journal's one live connection, shared by both views.
export type JournalLive = {stream: StreamMode; aliveAt: number; changes: number; finished: boolean};

function AttemptsLog({live: {stream, aliveAt, changes, finished}}: {live: JournalLive}) {
    const t = useT()
    const {event, canManage, keys} = useManager();
    // Searching looks through the sent answers only for who may read them (the server checks).
    const readsAnswers = keys ? keys.includes("event.attempts.answers.read") : canManage;
    const eventID = event.EventID;
    const teamMode = event.Participation === 1;
    const flags = useIntegrityFlags(eventID);
    const [selectedID, setSelectedID] = useSessionDraftState<string | null>("selected-attempt", null, {dirty: () => false});
    const [correcting, setCorrecting] = useState(false);
    const [readAt, setReadAt] = useState(0);
    const shared = useJournalDefs();
    const defs: FilterDef[] = [...shared.slice(0, -1), {key: "correct", label: t("manage.attempts.col.result"), type: "choice", ops: ["in"], single: true, options: [{value: "yes", label: t("manage.attempts.filter.correct")}, {value: "no", label: t("manage.attempts.filter.incorrect")}]}, ...shared.slice(-1)];
    const toFilters = (bag: FilterBag): AttemptFilters => ({...journalQuery(bag), correct: chosen(bag, "correct")[0] ? chosen(bag, "correct")[0] === "yes" : null});
    // The server pages by cursors, and so does the table.
    async function read({bag, search, pageSize, sortBy, sortDir, cursor}: ListQuery) {
        const filters = {...toFilters(bag), search};
        const sort = {key: sortBy, desc: sortDir === "desc"};
        try {
            const result = await getManageAttempts(eventID, filters, cursor ?? null, pageSize, sort);
            setReadAt(clock());
            return result;
        } catch (failure) {
            // A stale cursor is rejected by the server: start from the first page.
            if (!(failure instanceof AttemptsCursorError)) throw failure;
            return getManageAttempts(eventID, filters, null, pageSize, sort);
        }
    }
    const who = (attempt: ManageAttempt) => teamMode ? attempt.TeamName || t("manage.attempts.team") : attempt.ParticipantName || t("manage.attempts.participant");
    const {offset} = zoneLabel();
    const columns: ColumnDef<ManageAttempt>[] = [
        {key: teamMode ? "team" : "participant", sort: teamMode ? "team" : "participant", label: teamMode ? t("manage.attempts.col.team") : t("manage.attempts.col.participant"), width: 150, floor: 116,
            cell: attempt => <button className="event-journal__open" type="button" aria-label={t("manage.attempts.openAttempt", {challenge: attempt.ChallengeName || t("manage.attempts.challenge"), name: who(attempt)})} onClick={() => open(attempt)}>
                <strong data-overflow-tip={who(attempt)}>{who(attempt)}</strong>
            </button>},
        ...(teamMode ? [{key: "person", label: t("manage.attempts.col.participant"), width: 140, floor: 112, cell: (attempt: ManageAttempt) => attempt.ParticipantName || "—"}] : []),
        {key: "time", sort: "time", firstDesc: true, label: t("manage.attempts.col.time", {offset}), width: 150, floor: 120, cell: attempt => <time dateTime={attempt.ReceivedAt}>{journalTime().format(new Date(attempt.ReceivedAt))}</time>},
        {key: "challenge", sort: "challenge", beside: true, label: t("manage.attempts.col.challenge"), width: 160, floor: 118, cell: attempt => attempt.ChallengeName || t("manage.attempts.challenge")},
        // The sent answer opens right in the row, for who may read answers; the right one is in the panel only.
        ...(readsAnswers ? [{key: "answer", label: t("manage.attempts.answer"), width: 170, floor: 154, cell: (attempt: ManageAttempt) => attempt.AnswerAvailable ? <SentAnswer eventID={eventID} attemptID={attempt.ID} /> : "—"}] : []),
        {key: "result", sort: "result", beside: true, label: t("manage.attempts.col.result"), width: 180, floor: 148, phone: "end", cell: attempt => <span className="event-journal__result"><ResultTag attempt={attempt} /><MarkerFor flags={flags} attempt={attempt} /></span>},
        {key: "points", sort: "points", firstDesc: true, label: t("manage.attempts.col.points"), width: 80, floor: 80, phone: "end", short: attempt => attempt.Points === null ? null : tPlural("manage.attempts.pointsShort", attempt.Points), cell: attempt => <span className="ib-num">{attempt.Points === null ? t("manage.attempts.noPoints") : points().format(attempt.Points)}</span>},
        {key: "attempts", label: t("manage.attempts.col.attempts"), width: 130, floor: 112, short: attempt => attempt.AttemptsAllowed === null ? t("manage.attempts.attemptShort", {used: attempt.AttemptsUsed}) : t("manage.attempts.attemptOfShort", {used: attempt.AttemptsUsed, allowed: attempt.AttemptsAllowed}), cell: attempt => <span className="ib-num">{attempt.AttemptsAllowed === null ? attempt.AttemptsUsed : t("manage.attempts.usedOf", {used: attempt.AttemptsUsed, allowed: attempt.AttemptsAllowed})}</span>},
    ];
    const list = useIndexList<ManageAttempt>({table: "event.journal.attempts", scope: eventID, columns, identity: teamMode ? "team" : "participant", defs, defaultSort: {key: "time", dir: "desc"}, rowId: attempt => attempt.ID, fetch: read, cursor: true});
    useLinkedFilters(list.bag, list.setBag);
    // Realtime: the stream says "changed", the rows are read again; polling when it fails.
    const {reload} = list;
    useEffect(() => {if (changes) reload();}, [changes]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (stream !== "fallback") return;
        const timer = setInterval(reload, ATTEMPTS_POLL_SECONDS * 1000);
        return () => clearInterval(timer);
    }, [stream]); // eslint-disable-line react-hooks/exhaustive-deps
    const filters = toFilters(list.bag);
    const challengeName = defs.find(def => def.key === "task")?.options?.find(item => item.value === filters.challengeID)?.label ?? "";
    const selected = list.rows.find(item => item.ID === selectedID) ?? null;
    const open = (attempt: ManageAttempt) => setSelectedID(attempt.ID);

    const actions = <PageAction>
        {!finished && <LiveStatus freshness={{kind: "stream", mode: stream, pollSeconds: ATTEMPTS_POLL_SECONDS, failing: !!list.error}} updatedAt={Math.max(readAt, aliveAt)} />}
        {canManage && filters.challengeID && <button className="ib-btn" type="button" onClick={() => setCorrecting(true)}>{t("manage.corrections.open")}</button>}
        <ExportMenu run={() => downloadAttemptsCSV(eventID, {...filters, search: list.search})} />
    </PageAction>;

    return <>
        {actions}
        <div className="journal-list event-table-bleed ib-index">
            <IndexTable<ManageAttempt> bare list={list} columns={columns} identity={teamMode ? "team" : "participant"} title={t("manage.journal.view.attempts")} rowId={attempt => attempt.ID} rowLabel={who} defs={defs}
                searchLabel={t(readsAnswers ? "manage.attempts.search" : "manage.attempts.searchNames")} emptyLabel={t("manage.attempts.emptyFiltered")} emptyInitialLabel={t("manage.attempts.empty")} errorLabel={t("manage.attempts.loadFailed")} actionsLabel={t("manage.attempts.col.result")}
                onRowClick={open} current={selected?.ID} details={selected ? <AttemptDetails key={selected.ID} eventID={eventID} attempt={selected} who={who(selected)} offset={offset} canManage={canManage} teamMode={teamMode}
                    tag={<ResultTag attempt={selected} />} points={selected.Points === null ? t("manage.attempts.noPoints") : points().format(selected.Points)} onChanged={reload} onClose={() => setSelectedID(null)} /> : null} />
        </div>
        {filters.challengeID && <QuestionCorrectionDialog eventID={eventID} challengeID={filters.challengeID} challengeName={challengeName} open={correcting} onClose={() => setCorrecting(false)} />}
    </>;
}
