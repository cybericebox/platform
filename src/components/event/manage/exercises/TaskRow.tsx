"use client";

import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useState} from "react";
import {ChevronRight, FilePenLine, Lightbulb, LightbulbOff} from "lucide-react";
import {QuestionCorrectionDialog} from "@/components/event/manage/corrections/QuestionCorrectionDialog";
import {toast} from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {
    updateEventBoardChallenge, updateEventChallengeHintCosts, updateEventChallengeScoring,
    type EventBoardChallenge, type EventExerciseAttachment,
} from "@/api/manageChallenges";
import type {ManageLifecycle, ManageScoring} from "@/api/manage";
import {AttemptLimitField} from "@/components/event/manage/AttemptLimitField";
import {hintLevelLabel, hintPlainText} from "@/components/event/challenges/hintModel";
import {withTimeDecayFloor} from "@/components/event/manage/scoringFloor";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {EventButton} from "@/components/ui/EventButton";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {t} from "@/i18n/t";
import {attachmentActionError, hintCostChanges, hintCostDraftValid} from "./attachmentModel";
import {descriptionFirstLine} from "./challengeOrder";
import {DEFAULT_PROFILE, MAX_TASK_POINTS, decayOptions, decayProblem, dynamicErrors, dynamicValid, numberOf, scoringSummary, staticPointsValid, type DynamicProfile, type ScoringMode} from "./scoringModel";
import {ScoringChangeConfirm, recomputesResults} from "./ScoringChangeConfirm";
import {hintIndicator, isChoiceKind, taskBadges, taskKind, type HintIndicator, type StandReadiness} from "./taskRowModel";

type ScoringKind = "event" | "static" | "dynamic";
type ScoringDraft = {kind: ScoringKind; points: string; profile: DynamicProfile};

function scoringDraftOf(challenge: EventBoardChallenge): ScoringDraft {
    const override = challenge.ScoringOverride;
    const kind: ScoringKind = !override ? "event" : override.Mode === 0 ? "static" : "dynamic";
    const profile: DynamicProfile = override && override.Mode !== 0 ? override : DEFAULT_PROFILE;
    return {kind, points: String(challenge.Points), profile};
}

// Board fields the per-challenge PUT always sends in full.
const boardFields = (challenge: EventBoardChallenge) => ({Points: challenge.Points, HintsEnabled: challenge.HintsEnabled});

// A required whole-number field with the /manage required marker and its
// inline error.
export function RequiredNumber({id, title, help, value, min, max, error, disabled, onChange}: {
    id: string; title: string; help: string; value: string; min: number; max?: number; error: string; disabled: boolean; onChange: (value: string) => void;
}) {
    return <div className="event-manage-field event-task__number">
        <ManageFieldLabel htmlFor={id} title={title} help={help} required />
        <input id={id} className="event-manage-input" type="number" inputMode="numeric" min={min} max={max} step={1} required value={Number.isNaN(Number(value)) ? "" : value}
            aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} onChange={changeEvent => onChange(changeEvent.target.value)} disabled={disabled} />
        {error && <p className="event-manage-validation" id={`${id}-error`} role="alert">{error}</p>}
    </div>;
}

// “Scoring” of one task: its points (from the table or set by hand) and, for a flag task, how they are scored.
function TaskScoring({eventID, attachmentID, challenge, scoring, lifecycle, disabled, onSaved}: {
    eventID: string; attachmentID: string; challenge: EventBoardChallenge; scoring: ManageScoring; lifecycle: ManageLifecycle;
    disabled: boolean; onSaved: () => Promise<unknown>;
}) {
    const [edit, setDraft] = useSessionDraftState<ScoringDraft | null>(`task-score-${attachmentID}-${challenge.ID}`, null);
    const draft = edit ?? scoringDraftOf(challenge);
    const [saving, setSaving] = useState(false);
    const [resetting, setResetting] = useState(false);
    // The change that waits for the answer to «change the scoring?».
    const [asking, setAsking] = useState<"save" | "table" | null>(null);
    const ask = (change: "save" | "table", run: () => void) => recomputesResults(lifecycle) ? setAsking(change) : run();
    const original = scoringDraftOf(challenge);
    // Only a flag task can score dynamically; every other one has its own points.
    const flag = taskKind(challenge) === "flag";
    const pointsChanged = Number(draft.points) !== Number(original.points);
    const scoringChanged = flag && (draft.kind !== original.kind
        || (draft.kind === "dynamic" && JSON.stringify(withTimeDecayFloor(draft.profile)) !== JSON.stringify(withTimeDecayFloor(original.profile))));
    const changed = pointsChanged || scoringChanged;
    useDraftDirty(`task-score-${attachmentID}-${challenge.ID}`, changed);
    const own = flag && draft.kind === "dynamic";
    const problem = own ? decayProblem(draft.profile.Mode, lifecycle) : "";
    const pointsValid = staticPointsValid(draft.points, true);
    const valid = pointsValid && (!own || dynamicValid(draft.profile));
    // The event's own scoring applies to every task; the points stay the task's.
    const locked = disabled || scoring.ForceEventScoring;
    const updateProfile = (patch: Partial<DynamicProfile>) => setDraft({...draft, profile: {...draft.profile, ...patch}});
    const errors = own ? dynamicErrors(draft.profile) : {min: "", floor: ""};
    const fieldID = `task-${challenge.ID}`;

    async function save() {
        if (disabled || saving || !changed || !valid || problem) return;
        setSaving(true);
        try {
            if (pointsChanged) await updateEventBoardChallenge(eventID, attachmentID, challenge.ID, {...boardFields(challenge), Points: Number(draft.points)});
            if (scoringChanged && !locked) {
                const override = draft.kind === "event" ? null : draft.kind === "static" ? {Mode: 0 as const, MinPercent: 0, FloorAtPercent: 0} : withTimeDecayFloor(draft.profile);
                await updateEventChallengeScoring(eventID, attachmentID, challenge.ID, override);
            }
            await onSaved();
            setDraft(current => current === draft ? null : current);
            toast.success(t("manage.challenges.scoring.saved"));
        } catch (failure) {toastFailure(failure, t("manage.challenges.scoring.saveFailed"));}
        finally {setSaving(false);}
    }

    async function takeFromTable() {
        if (disabled || resetting) return;
        setResetting(true);
        try {
            await updateEventBoardChallenge(eventID, attachmentID, challenge.ID, {...boardFields(challenge), PointsFromTable: true});
            await onSaved();
            setDraft(null);
        } catch (failure) {toastFailure(failure, t("manage.challenges.scoring.saveFailed"));}
        finally {setResetting(false);}
    }

    const kinds = [
        {value: "event", label: t("manage.challenges.task.scoringEvent")},
        {value: "static", label: t("manage.challenges.scoring.static")},
        {value: "dynamic", label: t("manage.challenges.scoring.dynamic")},
    ];
    return <section className="event-task__section" aria-labelledby={`task-scoring-${challenge.ID}`}>
        <h4 id={`task-scoring-${challenge.ID}`}>{t("manage.challenges.scoring.title")}</h4>
        {flag && scoring.ForceEventScoring && <p className="event-task__note">{t("manage.challenges.task.scoringForced")}</p>}
        <div className="event-task__fields">
            <RequiredNumber id={`${fieldID}-points`} title={t("manage.challenges.scoring.staticPoints")} help={t("manage.challenges.task.staticPointsHelp")}
                value={draft.points} min={1} max={MAX_TASK_POINTS} error={pointsValid ? "" : t("manage.challenges.scoring.staticInvalid", {max: MAX_TASK_POINTS})} disabled={disabled} onChange={points => setDraft({...draft, points})} />
            {flag && <div className="event-manage-field event-task__kind">{t("manage.challenges.task.scoringKind")}
                <EventSelect ariaLabel={t("manage.challenges.task.scoringKindFor", {name: challenge.Snapshot.name})} value={draft.kind} options={kinds} onValueChange={kind => setDraft({...draft, kind: kind as ScoringKind})} disabled={locked} /></div>}
            {flag && draft.kind === "event" && <p className="event-task__summary">{scoringSummary(scoring, challenge.Points)}</p>}
            {own && <>
                <div className="event-manage-field event-task__kind">{t("manage.challenges.scoring.decay")}
                    <EventSelect ariaLabel={t("manage.challenges.scoring.decay")} value={String(draft.profile.Mode)} options={decayOptions()} onValueChange={mode => updateProfile({Mode: Number(mode) as ScoringMode})} disabled={locked} /></div>
                <RequiredNumber id={`${fieldID}-min`} title={t("manage.scoring.minPercent")} help={t("manage.scoring.minPercentHelp")} value={String(draft.profile.MinPercent)} min={0} max={100}
                    error={errors.min} disabled={locked} onChange={value => updateProfile({MinPercent: numberOf(value)})} />
                {draft.profile.Mode !== 3 && <RequiredNumber id={`${fieldID}-floor`} title={t("manage.scoring.floor")} help={t("manage.scoring.floorHelp")} value={String(draft.profile.FloorAtPercent)} min={1} max={100}
                    error={errors.floor} disabled={locked} onChange={value => updateProfile({FloorAtPercent: numberOf(value)})} />}
            </>}
        </div>
        {problem && <p className="event-manage-feedback event-manage-feedback--error" role="alert">{problem}</p>}
        {challenge.PointsManual && <EventButton busy={resetting} busyLabel={t("common.busy.saving")} className="ib-btn ib-btn--sm event-task__save" type="button" disabled={disabled} onClick={() => ask("table", () => void takeFromTable())}>{t("manage.challenges.task.pointsFromTable")}</EventButton>}
        <EventButton saveDirty={changed} busy={saving} busyLabel={t("common.busy.saving")} className="ib-btn ib-btn--sm ib-btn--primary event-task__save" type="button" disabled={disabled || !valid || !!problem} onClick={() => ask("save", () => void save())}>{t("common.save")}</EventButton>
        <ScoringChangeConfirm open={asking !== null} onCancel={() => setAsking(null)} onConfirm={() => {const change = asking; setAsking(null); void (change === "table" ? takeFromTable() : save());}} />
    </section>;
}

// “Hints”: on/off plus the event's price per hint (the catalog sets only the level).
function TaskHints({eventID, attachmentID, challenge, hintsDisabled, disabled, onSaved, onHintsEnabled}: {
    eventID: string; attachmentID: string; challenge: EventBoardChallenge; hintsDisabled: boolean; disabled: boolean; onSaved: () => Promise<unknown>; onHintsEnabled: (enabled: boolean) => void;
}) {
    const [drafts, setDrafts] = useSessionDraftState<Record<string, string>>(`task-hints-${attachmentID}-${challenge.ID}`, {});
    const [saving, setSaving] = useState(false);
    const changes = hintCostChanges(challenge.Hints, drafts);
    useDraftDirty(`task-hints-${attachmentID}-${challenge.ID}`, changes.length > 0);
    const valid = Object.values(drafts).every(hintCostDraftValid);
    const locked = disabled;

    async function saveCosts() {
        if (locked || saving || !valid || changes.length === 0) return;
        setSaving(true);
        try {
            await updateEventChallengeHintCosts(eventID, attachmentID, challenge.ID, changes);
            await onSaved();
            setDrafts(current => current === drafts ? {} : current);
            toast.success(t("manage.exercises.hints.saved"));
        } catch (error) {toastFailure(error, attachmentActionError(error, t("manage.exercises.hints.saveFailed")));}
        finally {setSaving(false);}
    }

    return <section className="event-task__section" aria-labelledby={`task-hints-${challenge.ID}`}>
        <h4 id={`task-hints-${challenge.ID}`}>{t("manage.exercises.hints.title")}</h4>
        {challenge.Hints.length === 0 ? <p className="event-task__note">{t("manage.challenges.task.noHints")}</p> : <>
            <EventSwitch className="event-manage-form__switch" checked={challenge.HintsEnabled} onCheckedChange={onHintsEnabled} disabled={disabled} label={t("manage.challenges.task.hintsEnabled")} />
            {hintsDisabled && <p className="event-task__note">{t("manage.challenges.task.hintsDisabledByEvent")}</p>}
            <ol className="event-exercise-hints__list">{challenge.Hints.map((hint, index) => {
                const value = drafts[hint.ID] ?? String(hint.Cost);
                const text = hintPlainText(hint.Text);
                return <li className="event-exercise-hints__item" key={hint.ID}>
                    <span className="event-exercise-hints__name">{t("manage.exercises.unlocks.hintNumber", {number: index + 1})}</span>
                    <span className="event-exercise-hints__level">{hintLevelLabel(hint.Level)}</span>
                    {text ? <EventTooltip content={text} className="event-exercise-hints__tip" truncated>{() => <span className="event-exercise-hints__text">{text}</span>}</EventTooltip> : <span className="event-exercise-hints__text">{t("manage.exercises.hints.noText")}</span>}
                    <label className="event-exercise-hints__cost">
                        <span className="event-manage-visually-hidden">{t("manage.exercises.hints.costLabel", {number: index + 1})}</span>
                        <input className="event-manage-input" type="number" inputMode="numeric" min={0} max={10000} step={1} value={value} placeholder="0"
                            aria-invalid={!hintCostDraftValid(value)} aria-describedby={!hintCostDraftValid(value) ? `hint-cost-${hint.ID}-error` : undefined} disabled={locked}
                            onChange={changeEvent => setDrafts(current => ({...current, [hint.ID]: changeEvent.target.value}))} />
                        <span className="event-exercise-hints__unit">{t("manage.exercises.hints.points")}</span>
                        {!hintCostDraftValid(value) && <span id={`hint-cost-${hint.ID}-error`} className="event-manage-validation" role="alert">{t("manage.exercises.hints.invalid")}</span>}
                    </label>
                </li>;
            })}</ol>
            <EventButton saveDirty={changes.length > 0} busy={saving} busyLabel={t("common.busy.saving")} className="ib-btn ib-btn--sm ib-btn--primary event-task__save" type="button" disabled={locked || !valid} onClick={() => void saveCosts()}>{t("manage.exercises.hints.save")}</EventButton>
        </>}
    </section>;
}

// “Attempts”: the task's own limit of wrong flag submissions; empty = the event's value. Saves like the hints switch:
// at once, queued, nothing disabled while it runs.
function TaskAttempts({challenge, eventAttempts, disabled, onMaxAttempts}: {
    challenge: EventBoardChallenge; eventAttempts: number | null; disabled: boolean; onMaxAttempts: (limit: number | null) => void;
}) {
    const placeholder = eventAttempts === null ? t("manage.challenges.task.attemptsPlaceholderNone") : t("manage.challenges.task.attemptsPlaceholderLimit", {limit: eventAttempts});
    return <section className="event-task__section" aria-labelledby={`task-attempts-${challenge.ID}`}>
        <h4 id={`task-attempts-${challenge.ID}`}>{t("manage.challenges.task.attemptsTitle")}</h4>
        <AttemptLimitField id={`task-${challenge.ID}-attempts`} title={t("manage.challenges.task.attemptsLabel")} help={t("manage.challenges.task.attemptsHelp")}
            value={challenge.MaxFlagAttempts} placeholder={placeholder} disabled={disabled} onCommit={onMaxAttempts} />
    </section>;
}

// Lightbulb + count with an explaining tooltip; muted and struck when
// participants do not see the hints.
export function HintMark({hints}: {hints: HintIndicator}) {
    return <EventTooltip content={hints.tooltip}>{id => <span className={`event-task__hints${hints.shown ? "" : " is-hidden"}`} aria-describedby={id}>
        {hints.shown ? <Lightbulb size={14} aria-hidden="true" /> : <LightbulbOff size={14} aria-hidden="true" />}{hints.count}
        <span className="event-manage-visually-hidden">{hints.tooltip}</span>
    </span>}</EventTooltip>;
}

// One task of a set: a thin row (name, first description line, badges) that
// expands into “Scoring”, “Hints” and “Attempts”. A task has no actions of its own:
// a set is edited, shown and removed as a whole.
export function TaskRow({eventID, attachment, challenge, scoring, lifecycle, hintsDisabled, stand, canManage, eventAttempts, eventChoiceAttempts, onSaved, onHintsEnabled, onMaxAttempts}: {
    eventID: string; attachment: EventExerciseAttachment; challenge: EventBoardChallenge; scoring: ManageScoring; lifecycle: ManageLifecycle;
    hintsDisabled: boolean; stand: StandReadiness | null; canManage: boolean; eventAttempts: number | null; eventChoiceAttempts: number | null; onSaved: () => Promise<unknown>;
    onHintsEnabled: (challengeID: string, enabled: boolean) => void; onMaxAttempts: (challengeID: string, limit: number | null) => void;
}) {
    const [open, setOpen] = useSessionDraftState(`task-open-${attachment.ID}-${challenge.ID}`, false, {dirty: () => false});
    const toggle = () => setOpen(current => !current);
    const hints = hintIndicator(challenge, hintsDisabled);
    const line = descriptionFirstLine(challenge.Snapshot.description, challenge.Snapshot.placeholders);
    const panelID = `task-panel-${challenge.ID}`;
    const [correcting, setCorrecting] = useState(false);
    // A theory task is only read: nothing to score, hint, retry or correct.
    const kind = taskKind(challenge);
    const practice = kind !== "theory";
    return <li className={`event-task${open ? " is-open" : ""}`}>
        {/* The row toggles the task; its buttons and links keep their own action. */}
        <div className="event-task__row" onClick={clickEvent => { if (practice && !(clickEvent.target as HTMLElement).closest("button, a")) toggle(); }}>
            {!practice && <span className="event-task__toggle-space" aria-hidden="true" />}
            {practice && <EventTooltip content={t(open ? "manage.challenges.task.collapse" : "manage.challenges.task.expand", {name: challenge.Snapshot.name})} silent>{() => <button type="button" className="event-task__toggle" aria-expanded={open} aria-controls={panelID}
                aria-label={t(open ? "manage.challenges.task.collapse" : "manage.challenges.task.expand", {name: challenge.Snapshot.name})} onClick={toggle}>
                <ChevronRight className="event-task__chevron" size={16} aria-hidden="true" />
            </button>}</EventTooltip>}
            <span className="event-task__text"><strong>{challenge.Snapshot.name}</strong>{line && <span>{line}</span>}</span>
            <span className="event-task__badges">
                {hints && <HintMark hints={hints} />}
                {taskBadges(challenge, stand).map(badge => <span key={badge.key} className={`ib-tag ib-tag--sm${badge.tone ? ` ib-tag--${badge.tone}` : ""}`}>{badge.label}</span>)}
            </span>
            {canManage && practice && <EventTooltip content={t("manage.corrections.open")} silent>{() => <button type="button" className="ib-icon-btn ib-icon-btn--sm event-task__correct" aria-label={t("manage.corrections.openFor", {name: challenge.Snapshot.name})} onClick={() => setCorrecting(true)}>
                <FilePenLine size={16} aria-hidden="true" />
            </button>}</EventTooltip>}
        </div>
        {correcting && <QuestionCorrectionDialog eventID={eventID} challengeID={challenge.ID} challengeName={challenge.Snapshot.name} open onClose={() => setCorrecting(false)} />}
        {practice && open && <div className="event-task__panel" id={panelID}>
            <TaskScoring eventID={eventID} attachmentID={attachment.ID} challenge={challenge} scoring={scoring} lifecycle={lifecycle} disabled={!canManage} onSaved={onSaved} />
            <TaskHints eventID={eventID} attachmentID={attachment.ID} challenge={challenge} hintsDisabled={hintsDisabled} disabled={!canManage} onSaved={onSaved} onHintsEnabled={enabled => onHintsEnabled(challenge.ID, enabled)} />
            <TaskAttempts challenge={challenge} eventAttempts={isChoiceKind(kind) ? eventChoiceAttempts : eventAttempts} disabled={!canManage} onMaxAttempts={limit => onMaxAttempts(challenge.ID, limit)} />
        </div>}
    </li>;
}
