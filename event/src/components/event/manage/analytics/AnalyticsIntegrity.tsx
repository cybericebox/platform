"use client";

import { useT } from "@/i18n/useT"
import {useRememberedState} from "@/utils/rememberedState";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {ApiErrorCode} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import Link from "next/link";
import {Fragment, useId, useState} from "react";
import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {ChevronDown, ChevronRight, Download, RotateCcw, SlidersHorizontal} from "lucide-react";
import {
    clampThresholds, defaultIntegrityFilters, deleteIntegrityReview, getAnalyticsIntegrity, integrityExportPath, integrityJournalHref, integrityKinds, integrityLevels,
    isDismissible, maxReviewNoteLength, putIntegrityReview, thresholdLimits, thresholdsEqual,
    type IntegrityFilters, type IntegrityItem, type IntegrityKind, type IntegritySignal, type IntegrityReviewedFilter, type IntegrityThresholds,
} from "@/api/manageAnalyticsIntegrity";
import {csvFileName, downloadManageCSV} from "@/api/csvDownload";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {ManageTable, type ManageTableState} from "@/components/event/manage/ManageTable";
import {useManager} from "@/components/event/manage/ManagerShell";
import {useCanExport} from "@/components/event/manage/managerContext";
import {useJournalOptions} from "@/components/event/manage/journalShared";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {NoAccessPicture} from "@/components/state-pictures/StatePicture";
import {EventButton} from "@/components/ui/EventButton";
import {EventSelect} from "@/components/ui/EventSelect";
import {useModeText} from "./modeText";
import {formatCount, formatDateTime} from "./analyticsFormat";
import {AnalyticsPage} from "./AnalyticsPage";
import {AnalyticsPeriodFilter} from "./AnalyticsPeriodFilter";
import {DismissalsPanel, DismissDialog, integrityErrorMessage, type DismissDraft} from "./IntegrityDismissals";
import {formatClock, integrityFlagsKey, integrityKey, kindLabel, kindReason, levelLabel, signalEvidence} from "./integrityModel";
import {loadThresholds, saveThresholds} from "./integrityThresholds";
import {useAnalyticsAccess} from "./useAnalyticsAccess";
import {useAnalyticsPeriod} from "./useAnalyticsPeriod";
import "./analyticsIntegrity.css";
import {zoneOffset} from "@/utils/dateTime";

export const INTEGRITY_POLL_SECONDS = 30;

const all = "all";
const reviewedOptions: IntegrityReviewedFilter[] = ["no", "yes", "all"];

export type IntegrityInitialFilters = {teamId?: string; challengeId?: string};

function ThresholdsPanel({defaults, applied, onApply, onReset}: {defaults: IntegrityThresholds; applied: IntegrityThresholds; onApply: (value: IntegrityThresholds) => void; onReset: () => void}) {
    const t = useT()
    const {tm} = useModeText();
    const id = useId();
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState<IntegrityThresholds>(applied);
    const changed = !thresholdsEqual(clampThresholds(draft), applied);
    const isDefault = thresholdsEqual(applied, defaults);
    const number = (value: string) => value === "" ? 0 : Number(value);
    const unit = <span>{t("manage.analytics.integrity.thresholds.unitSeconds")}</span>;
    return <section className="event-integrity-thresholds" aria-label={t("manage.analytics.integrity.thresholds.title")}>
        <button className="event-integrity-thresholds__toggle" type="button" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen(value => !value)}>
            <SlidersHorizontal size={16} aria-hidden="true" /> <strong>{t("manage.analytics.integrity.thresholds.title")}</strong>
            {!isDefault && <span className="ib-tag ib-tag--sm">{t("manage.analytics.integrity.thresholds.changed")}</span>}
            {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        </button>
        {open && <div id={`${id}-body`} className="event-integrity-thresholds__body">
            <p className="event-integrity__notice">{t("manage.analytics.integrity.thresholds.subtitle")}</p>
            <h3 className="event-integrity-thresholds__group">{t("manage.analytics.integrity.thresholds.floorsTitle")}</h3>
            <div className="event-integrity-thresholds__grid">
                {integrityLevels.map(level => <div className="event-manage-field" key={level}>
                    <ManageFieldLabel htmlFor={`${id}-floor-${level}`} title={levelLabel(level)} help={t("manage.analytics.integrity.thresholds.floorHelp", {default: defaults.FloorSeconds[level], min: thresholdLimits.floor.min, max: thresholdLimits.floor.max})} />
                    <div className="event-integrity-thresholds__input">
                        <input id={`${id}-floor-${level}`} className="ib-input" type="number" inputMode="numeric" min={thresholdLimits.floor.min} max={thresholdLimits.floor.max} value={draft.FloorSeconds[level]}
                            onChange={event => setDraft(current => ({...current, FloorSeconds: {...current.FloorSeconds, [level]: number(event.target.value)}}))} />
                        {unit}
                    </div>
                </div>)}
            </div>
            <h3 className="event-integrity-thresholds__group">{t("manage.analytics.integrity.thresholds.othersTitle")}</h3>
            <div className="event-integrity-thresholds__grid">
                {([["BruteForceAttempts", "count"], ["BruteForceWindowSeconds", "seconds"], ["FollowGapSeconds", "seconds"]] as const).map(([key, kind]) => <div className="event-manage-field" key={key}>
                    <ManageFieldLabel htmlFor={`${id}-${key}`} title={t(`manage.analytics.integrity.thresholds.${key}`)} help={tm(`manage.analytics.integrity.thresholds.${key}Help`, {default: defaults[key], min: thresholdLimits[key].min, max: thresholdLimits[key].max})} />
                    <div className="event-integrity-thresholds__input">
                        <input id={`${id}-${key}`} className="ib-input" type="number" inputMode="numeric" min={thresholdLimits[key].min} max={thresholdLimits[key].max} value={draft[key]}
                            onChange={event => setDraft(current => ({...current, [key]: number(event.target.value)}))} />
                        {kind === "seconds" ? unit : <span>{t("manage.analytics.integrity.thresholds.unitCount")}</span>}
                    </div>
                </div>)}
            </div>
            <div className="event-integrity-thresholds__actions">
                <button className="ib-btn ib-btn--sm" type="button" disabled={isDefault && !changed} onClick={() => {setDraft(defaults); onReset();}}><RotateCcw size={14} aria-hidden="true" /> {t("manage.analytics.integrity.thresholds.reset")}</button>
                <button className="ib-btn ib-btn--sm ib-btn--primary" type="button" disabled={!changed} onClick={() => onApply(clampThresholds(draft))}>{t("manage.analytics.integrity.thresholds.apply")}</button>
            </div>
        </div>}
    </section>;
}

function ExportButton({eventID, period, filters, thresholds, disabled}: {eventID: string; period: {from: string | null; to: string | null}; filters: IntegrityFilters; thresholds: IntegrityThresholds | null; disabled: boolean}) {
    const t = useT()
    const canExport = useCanExport();
    const [busy, setBusy] = useState(false);
    async function download() {
        setBusy(true);
        try {await downloadManageCSV(eventID, integrityExportPath(period, filters, thresholds), csvFileName("analytics-integrity"));}
        catch (failure) {toastFailure(failure, t("manage.analytics.exportFailed"));}
        finally {setBusy(false);}
    }
    if (!canExport) return null;
    return <EventButton className="ib-btn" type="button" disabled={disabled || busy} busy={busy} busyLabel={t("common.busy.downloading")} onClick={() => void download()}><Download size={16} aria-hidden="true" /> {t("manage.analytics.export")}</EventButton>;
}

type ReviewDraft = {mode: "review" | "unreview"; item: IntegrityItem; note: string; busy: boolean; error: string | null; noteError?: string | null};

function ReviewDialog({draft, onChange, onClose, onConfirm}: {draft: ReviewDraft | null; onChange: (patch: Partial<ReviewDraft>) => void; onClose: () => void; onConfirm: () => void}) {
    const t = useT()
    const id = useId();
    const review = draft?.mode === "review";
    const subject = draft ? t("manage.analytics.integrity.review.subject", {team: draft.item.TeamName, task: draft.item.ChallengeName}) : undefined;
    return <ConfirmDialog open={!!draft} onCancel={onClose} tone={review ? "default" : "danger"} busy={draft?.busy ?? false} busyLabel={t(review ? "common.busy.reviewing" : "common.busy.dismissing")} error={draft?.error}
        title={t(review ? "manage.analytics.integrity.review.title" : "manage.analytics.integrity.unreview.title")}
        description={t(review ? "manage.analytics.integrity.review.description" : "manage.analytics.integrity.unreview.description")}
        subject={subject} confirmLabel={t(review ? "manage.analytics.integrity.review.confirm" : "manage.analytics.integrity.unreview.confirm")} onConfirm={onConfirm}>
        {review && draft && <div className="event-manage-field">
            <label htmlFor={`${id}-note`}>{t("manage.analytics.integrity.review.note")}</label>
            <textarea id={`${id}-note`} aria-invalid={!!draft.noteError || undefined} aria-describedby={draft.noteError ? `${id}-note-error` : undefined} className="event-manage-input" value={draft.note} maxLength={maxReviewNoteLength} disabled={draft.busy}
                placeholder={t("manage.analytics.integrity.review.notePlaceholder")} onChange={event => onChange({note: event.target.value, error: null, noteError: null})} />
            {draft.noteError && <p id={`${id}-note-error`} className="event-manage-validation" role="alert">{draft.noteError}</p>}
            <small className="event-integrity__counter">{t("manage.analytics.integrity.review.counter", {count: draft.note.length, max: maxReviewNoteLength})}</small>
        </div>}
    </ConfirmDialog>;
}

function SignalChip({signal}: {signal: IntegritySignal}) {
    const t = useT()
    const {teamMode} = useModeText();
    const tone = signal.Kind === "cross_flag" ? "ib-tag--danger" : signal.Info ? "" : "ib-tag--warn";
    const label = signal.Info ? t("manage.analytics.integrity.infoKind", {kind: kindLabel(signal.Kind, teamMode)}) : kindLabel(signal.Kind, teamMode);
    return <EventTooltip content={kindReason(signal.Kind, teamMode)} floating>{id => <span aria-describedby={id} className={`ib-tag ib-tag--sm ${tone}${signal.Info ? " event-integrity__chip--muted" : ""}`}>{label}</span>}</EventTooltip>;
}

function Evidence({item, canManage, onDismiss}: {item: IntegrityItem; canManage: boolean; onDismiss: (item: IntegrityItem, kind: IntegrityKind, key: string) => void}) {
    const t = useT()
    const {teamMode} = useModeText();
    const review = item.Review;
    return <div className="event-integrity__evidence">
        <ul>{item.Signals.map((signal, index) => <li key={`${signal.Kind}-${index}`}>
            <div className="event-integrity__signal">
                <SignalChip signal={signal} />
                <span>{signalEvidence(signal, item.Level, teamMode)}</span>
                {canManage && isDismissible(signal.Kind) && signal.Kind !== "shared_wrong" && <button className="ib-btn ib-btn--sm" type="button" onClick={() => onDismiss(item, signal.Kind, "")}>{t("manage.analytics.integrity.dismiss.action")}</button>}
            </div>
            {signal.Answers.length > 0 && <ul className="event-integrity__answers">{signal.Answers.map(answer => <li key={answer.Value}>
                <div className="event-integrity__signal">
                    <code className="event-integrity__value">{answer.Value}</code>
                    {canManage && <button className="ib-btn ib-btn--sm" type="button" onClick={() => onDismiss(item, signal.Kind, answer.Value)}>{t("manage.analytics.integrity.dismiss.answerAction")}</button>}
                </div>
                <ol className="event-integrity__order">{answer.Order.map((entry, position) => <li key={`${entry.TeamID}-${entry.At}`}>{t("manage.analytics.integrity.answerOrder", {n: position + 1, team: entry.TeamName, time: formatClock(entry.At)})}</li>)}</ol>
            </li>)}</ul>}
        </li>)}</ul>
        {review && <p className="event-integrity__review">
            <strong>{t("manage.analytics.integrity.reviewed")}</strong> {t("manage.analytics.integrity.reviewedBy", {name: review.ReviewedBy || t("manage.analytics.integrity.reviewerUnknown"), date: formatDateTime(review.ReviewedAt)})}
            {review.Note && <span className="event-integrity__note">{review.Note}</span>}
        </p>}
    </div>;
}

// “Integrity” (docs/ANTI-CHEAT.md): flagged solves with their evidence, hints
// for a person to review, never a verdict. Only for viewers with the sensitive
// level; no IP or device data is used.
export function AnalyticsIntegrity({initialFilters = {}}: {initialFilters?: IntegrityInitialFilters}) {
    const t = useT()
    const {teamMode, tm} = useModeText();
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const access = useAnalyticsAccess(eventID);
    const filter = useAnalyticsPeriod();
    const options = useJournalOptions();
    const [filters, setFilters] = useRememberedState<IntegrityFilters>(`integrity ${JSON.stringify(initialFilters)}`, () => ({...defaultIntegrityFilters, teamID: initialFilters.teamId ?? null, challengeID: initialFilters.challengeId ?? null}));
    // null: the server defaults. The page mounts in the browser only (the
    // manager shell waits for its access check), so storage is readable here.
    const [thresholds, setThresholds] = useState<IntegrityThresholds | null>(() => loadThresholds(eventID));
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
    const [draft, setDraft] = useSessionDraftState<ReviewDraft | null>("integrity-review", null, {serialize: value => value && {...value, busy: false, error: null}, dirty: value => !!value?.note.trim()});
    const [dismiss, setDismiss] = useSessionDraftState<DismissDraft | null>("integrity-dismiss", null, {dirty: value => !!value && (!!value.note.trim() || value.scope !== "event"), serialize: value => value && {...value, busy: false, error: null}});
    const [view, setView] = useState<"solves" | "dismissals">("solves");
    const allowed = access.data?.Sensitive === true;
    const query = useQuery({
        queryKey: [...integrityKey(eventID), filter.period.from, filter.period.to, filters, thresholds],
        queryFn: () => getAnalyticsIntegrity(eventID, filter.period, filters, thresholds),
        enabled: allowed,
        refetchInterval: INTEGRITY_POLL_SECONDS * 1000,
        refetchOnWindowFocus: false,
        placeholderData: keepPreviousData,
    });
    const data = query.data;
    const title = t("manage.analytics.section.integrity.title");
    const description = t("manage.analytics.section.integrity.description");
    const patchFilters = (patch: Partial<IntegrityFilters>) => setFilters(current => ({...current, ...patch}));
    const actions = <>
        <LiveStatus freshness={{kind: "polling", seconds: INTEGRITY_POLL_SECONDS, failing: query.isError}} updatedAt={query.dataUpdatedAt} />
        <ExportButton eventID={eventID} period={filter.period} filters={filters} thresholds={thresholds} disabled={!data} />
    </>;

    async function confirm() {
        if (!draft || draft.busy) return;
        const current = draft;
        setDraft({...current, busy: true, error: null, noteError: null});
        try {
            if (current.mode === "review") await putIntegrityReview(eventID, current.item.TeamChallengeID, current.note.trim());
            else await deleteIntegrityReview(eventID, current.item.TeamChallengeID);
            await Promise.all([queryClient.invalidateQueries({queryKey: integrityKey(eventID)}), queryClient.invalidateQueries({queryKey: integrityFlagsKey(eventID)})]);
            setDraft(null);
            toast.success(t(current.mode === "review" ? "manage.analytics.integrity.review.done" : "manage.analytics.integrity.unreview.done"));
        } catch (error) {
            const message = integrityErrorMessage(error, t(current.mode === "review" ? "manage.analytics.integrity.review.failed" : "manage.analytics.integrity.unreview.failed"));
            setDraft(error instanceof ManageApiError && error.code === ApiErrorCode.EventAnalyticsReviewNoteTooLong ? {...current, busy: false, error: null, noteError: message} : {...current, busy: false, error: message});
        }
    }

    if (access.isPending || (allowed && query.isPending)) return <AnalyticsPage title={title} description={description}>
        <div className="event-analytics__block"><EventLoading event={event} label={t("manage.analytics.integrity.loading")} /></div>
    </AnalyticsPage>;
    if (access.isError) return <AnalyticsPage title={title} description={description}>
        <div className="event-analytics__block"><EventLoadError message={t("manage.analytics.integrity.loadFailed")} error={access.error} onRetry={() => void access.refetch()} /></div>
    </AnalyticsPage>;
    if (!allowed) return <AnalyticsPage title={title} description={description}>
        <div className="event-analytics__block"><div data-empty-state className="event-block-state ib-empty"><NoAccessPicture /><p className="ib-empty__text">{t("manage.analytics.integrity.noAccess")}</p></div></div>
    </AnalyticsPage>;
    if (!data) return <AnalyticsPage title={title} description={description} actions={actions}>
        <div className="event-analytics__block"><EventLoadError message={t("manage.analytics.integrity.loadFailed")} error={query.error} onRetry={() => void query.refetch()} /></div>
    </AnalyticsPage>;

    const items = data.Items;
    const state: ManageTableState = items.length === 0 ? "empty" : "ready";
    const narrowed = filters.signal !== null || filters.teamID !== null || filters.challengeID !== null || filters.reviewed !== defaultIntegrityFilters.reviewed;
    const toggle = (key: string) => setExpanded(current => {const next = new Set(current); if (!next.delete(key)) next.add(key); return next;});
    const applied = data.Thresholds;

    return <AnalyticsPage title={title} description={description} actions={actions} filter={<AnalyticsPeriodFilter period={filter} />}>
        <div className="ib-seg event-integrity__views" role="group" aria-label={t("manage.analytics.integrity.views")}>
            {(["solves", "dismissals"] as const).map(value => <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}>{t(`manage.analytics.integrity.view.${value}`)}</button>)}
        </div>
        {view === "dismissals" ? <DismissalsPanel /> : <>
        <p className="event-integrity__notice">{t("manage.analytics.integrity.notice")}</p>
        <div className="event-integrity__chips" role="group" aria-label={t("manage.analytics.integrity.signalFilter")}>
            {integrityKinds.map((kind: IntegrityKind) => <EventTooltip key={kind} content={kindReason(kind, teamMode)} floating>{id => <button type="button" className="event-integrity__chip" aria-describedby={id} aria-pressed={filters.signal === kind} data-kind={kind}
                onClick={() => patchFilters({signal: filters.signal === kind ? null : kind})}>
                {kindLabel(kind, teamMode)} <span className="event-integrity__chip-count">{formatCount(data.Counts[kind])}</span>
            </button>}</EventTooltip>)}
        </div>
        <ThresholdsPanel key={JSON.stringify(applied)} defaults={data.Defaults} applied={applied}
            onApply={value => {const next = thresholdsEqual(value, data.Defaults) ? null : value; setThresholds(next); saveThresholds(eventID, next);}}
            onReset={() => {setThresholds(null); saveThresholds(eventID, null);}} />
        {data.Total > items.length && <p className="event-integrity__notice" role="status">{t("manage.analytics.integrity.truncated", {shown: items.length, total: data.Total})}</p>}
        <ManageTable emptyPicture={narrowed ? "search" : "table"} onReset={narrowed ? () => setFilters(defaultIntegrityFilters) : undefined} cards event={event} state={state} loadingLabel={t("manage.analytics.integrity.loading")} errorMessage={t("manage.analytics.integrity.loadFailed")}
            emptyMessage={t(narrowed ? "manage.analytics.integrity.emptyFiltered" : "manage.analytics.integrity.empty")} onRetry={() => void query.refetch()} busy={query.isFetching}
            toolbar={<>
                <EventSelect ariaLabel={tm("manage.analytics.integrity.teamFilter")} value={filters.teamID ?? all} options={options.teams} onValueChange={value => patchFilters({teamID: value === all ? null : value})} />
                <EventSelect ariaLabel={t("manage.analytics.integrity.taskFilter")} value={filters.challengeID ?? all} options={options.challenges} onValueChange={value => patchFilters({challengeID: value === all ? null : value})} />
                <div className="ib-seg" role="group" aria-label={t("manage.analytics.integrity.reviewedFilter")}>
                    {reviewedOptions.map(value => <button key={value} type="button" aria-pressed={filters.reviewed === value} onClick={() => patchFilters({reviewed: value})}>{t(`manage.analytics.integrity.reviewedOption.${value}`)}</button>)}
                </div>
            </>}
            head={<tr>
                <th scope="col" className="event-integrity__toggle-col"><span className="sr-only">{t("manage.analytics.integrity.col.evidence")}</span></th>
                <th scope="col">{tm("manage.analytics.integrity.col.team")}</th>
                <th scope="col">{t("manage.analytics.integrity.col.task")}</th>
                <th scope="col">{t("manage.analytics.integrity.col.time", {zone: zoneOffset()})}</th>
                <th scope="col">{t("manage.analytics.integrity.col.signals")}</th>
                <th scope="col" className="ib-num">{t("manage.analytics.integrity.col.count")}</th>
                <th scope="col" className="event-manage-table__actions-col"><span className="sr-only">{t("manage.analytics.integrity.col.actions")}</span></th>
            </tr>}>
            <tbody>{items.map(item => {
                const open = expanded.has(item.TeamChallengeID);
                return <Fragment key={item.TeamChallengeID}>
                    <tr>
                        <td className="event-integrity__toggle-col">
                            <button className="ib-btn ib-btn--sm ib-btn--icon" type="button" aria-expanded={open} aria-label={t("manage.analytics.integrity.toggle", {team: item.TeamName, task: item.ChallengeName})} onClick={() => toggle(item.TeamChallengeID)}>
                                {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                            </button>
                        </td>
                        <td><Link href={`/manage/people?team=${encodeURIComponent(item.TeamID)}`}>{item.TeamName}</Link></td>
                        <td><span className="event-integrity__task"><strong>{item.ChallengeName}</strong><span className="ib-tag ib-tag--sm">{levelLabel(item.Level)}</span></span></td>
                        <td className="event-manage-table__nowrap">{item.Solved ? formatDateTime(item.At) : <span className="event-manage-table__dim">{t("manage.analytics.integrity.unsolved")}</span>}</td>
                        <td><div className="event-manage-table__tags">
                            {item.Signals.map((signal, index) => <SignalChip key={`${signal.Kind}-${index}`} signal={signal} />)}
                            {item.Review && <span className="ib-tag ib-tag--sm ib-tag--ok">{t("manage.analytics.integrity.reviewed")}</span>}
                        </div></td>
                        <td className="ib-num">{formatCount(item.Signals.length)}</td>
                        <td className="event-manage-table__actions-col"><div className="event-integrity__actions">
                            <Link className="ib-btn ib-btn--sm" href={integrityJournalHref(item)}>{t("manage.analytics.integrity.openJournal")}</Link>
                            {canManage && (item.Review
                                ? <button className="ib-btn ib-btn--sm" type="button" onClick={() => setDraft({mode: "unreview", item, note: "", busy: false, error: null})}>{t("manage.analytics.integrity.unreview.action")}</button>
                                : <button className="ib-btn ib-btn--sm" type="button" onClick={() => setDraft({mode: "review", item, note: "", busy: false, error: null})}>{t("manage.analytics.integrity.review.action")}</button>)}
                        </div></td>
                    </tr>
                    {open && <tr className="event-integrity__detail"><td colSpan={7}><Evidence item={item} canManage={canManage} onDismiss={(target, kind, keyValue) => setDismiss({item: target, kind, keyValue, scope: "event", note: "", busy: false, error: null})} /></td></tr>}
                </Fragment>;
            })}</tbody>
        </ManageTable>
        </>}
        <DismissDialog draft={dismiss} onChange={patch => setDismiss(current => current && {...current, ...patch})} onClose={() => setDismiss(null)} onDone={() => setDismiss(null)} />
        <ReviewDialog draft={draft} onChange={patch => setDraft(current => current && {...current, ...patch})} onClose={() => setDraft(null)} onConfirm={() => void confirm()} />
    </AnalyticsPage>;
}
