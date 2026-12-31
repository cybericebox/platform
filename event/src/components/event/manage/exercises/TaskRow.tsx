"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import {CancelChanges} from "@ui/page/CancelChanges";
import {savedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useRef, useState, type ReactNode} from "react";
import {ChevronRight, Eye, Lightbulb, LightbulbOff} from "lucide-react";
import {TaskActions} from "./TaskActions";
import {TaskPreviewDialog} from "./TaskPreviewDialog";
import {useWrongMark, WrongMarkSign} from "./taskWrongMark";
import {toast} from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {
    updateEventBoardChallenge, updateEventChallengeHintCosts, updateEventChallengeScoring,
    type EventBoardChallenge, type EventChallengeHint, type EventExerciseAttachment,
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
import {attachmentActionError, hintCostChanges, hintCostDraftValid} from "./attachmentModel";
import {descriptionFirstLine} from "./challengeOrder";
import {DEFAULT_PROFILE, MAX_TASK_POINTS, decayOptions, decayProblem, dynamicErrors, dynamicValid, numberOf, scoringSummary, staticPointsValid, type DynamicProfile, type ScoringMode} from "./scoringModel";
import {DecayProblem, useDecayParts} from "./DecayProblem";
import {ScoringChangeConfirm, recomputesResults} from "./ScoringChangeConfirm";
import {hintIndicator, isUnscoredKind, taskBadges, taskKind, type HintIndicator, type StandReadiness} from "./taskRowModel";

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
        <PlainNumberField id={id} className="event-manage-input" min={min} max={max} step={1} required value={Number.isNaN(Number(value)) ? "" : value}
            aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} onChange={changeEvent => onChange(changeEvent.target.value)} disabled={disabled} />
        {error && <p className="event-manage-validation" id={`${id}-error`} role="alert">{error}</p>}
    </div>;
}

// A block of the open task: folded, its title says the short of what is inside.
function TaskFold({id, title, summary, children}: {id: string; title: string; summary: string; children: ReactNode}) {
    return <section className="event-task__section" aria-labelledby={id}>
        <details className="event-task__fold">
            <summary><ChevronRight size={16} aria-hidden="true" /><h4 id={id}>{title}</h4><span>· {summary}</span></summary>
            <div className="event-task__fold-body">{children}</div>
        </details>
    </section>;
}

// “Scoring” of one task: its points (from the table or set by hand) and, for a flag task, how they are scored.
function TaskScoring({eventID, attachmentID, challenge, scoring, lifecycle, disabled, onSaved}: {
    eventID: string; attachmentID: string; challenge: EventBoardChallenge; scoring: ManageScoring; lifecycle: ManageLifecycle;
    disabled: boolean; onSaved: () => Promise<unknown>;
}) {
    const t = useT()
    const [edit, setDraft] = useSessionDraftState<ScoringDraft | null>(`task-score-${attachmentID}-${challenge.ID}`, null, {open: true});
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
    const parts = useDecayParts(eventID);
    const problem = own ? decayProblem(draft.profile.Mode, lifecycle, parts.data) : "";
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
            savedToast(t, "saved.taskPoints");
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
    return <TaskFold id={`task-scoring-${challenge.ID}`} title={t("manage.challenges.scoring.title")} summary={t("manage.challenges.task.effectivePoints", {points: challenge.Points})}>
        {flag && scoring.ForceEventScoring && <p className="event-task__note">{t("manage.challenges.task.scoringForced")}</p>}
        <div className="event-task__fields">
            <RequiredNumber id={`${fieldID}-points`} title={t("manage.challenges.scoring.staticPoints")} help={t("manage.challenges.task.staticPointsHelp")}
                value={draft.points} min={1} max={MAX_TASK_POINTS} error={pointsValid ? "" : t("manage.challenges.scoring.staticInvalid", {max: MAX_TASK_POINTS})} disabled={disabled} onChange={points => setDraft({...draft, points})} />
            {flag && <div className="event-manage-field event-task__kind">{t("manage.challenges.task.scoringKind")}
                <EventSelect ariaLabel={t("manage.challenges.task.scoringKindFor", {name: challenge.Snapshot.name})} value={draft.kind} options={kinds} onValueChange={kind => setDraft({...draft, kind: kind as ScoringKind})} disabled={locked} /></div>}
            {flag && draft.kind === "event" && <p className="event-task__summary">{scoringSummary(scoring, challenge.Points)}</p>}
            {own && <>
                <div className="event-manage-field event-task__kind">{t("manage.challenges.scoring.decay")}
                    <EventSelect ariaLabel={t("manage.challenges.scoring.decay")} invalid={!!problem} describedBy={problem ? `${fieldID}-decay-problem` : undefined} value={String(draft.profile.Mode)} options={decayOptions()} onValueChange={mode => updateProfile({Mode: Number(mode) as ScoringMode})} disabled={locked} />
                    <DecayProblem id={`${fieldID}-decay-problem`} text={problem} /></div>
                <RequiredNumber id={`${fieldID}-min`} title={t("manage.scoring.minPercent")} help={t("manage.scoring.minPercentHelp")} value={String(draft.profile.MinPercent)} min={0} max={100}
                    error={errors.min} disabled={locked} onChange={value => updateProfile({MinPercent: numberOf(value)})} />
                {draft.profile.Mode !== 3 && <RequiredNumber id={`${fieldID}-floor`} title={t("manage.scoring.floor")} help={t("manage.scoring.floorHelp")} value={String(draft.profile.FloorAtPercent)} min={1} max={100}
                    error={errors.floor} disabled={locked} onChange={value => updateProfile({FloorAtPercent: numberOf(value)})} />}
            </>}
        </div>
        {challenge.PointsManual && <EventButton busy={resetting} busyLabel={t("common.busy.saving")} className="ib-btn ib-btn--sm event-task__save" type="button" disabled={disabled} onClick={() => ask("table", () => void takeFromTable())}>{t("manage.challenges.task.pointsFromTable")}</EventButton>}
        <CancelChanges dirty={changed} disabled={saving} onCancel={() => setDraft(null)} />
        <EventButton saveDirty={changed} busy={saving} busyLabel={t("common.busy.saving")} className="ib-btn ib-btn--sm ib-btn--primary event-task__save" type="button" disabled={disabled || !valid || !!problem} onClick={() => ask("save", () => void save())}>{t("common.save")}</EventButton>
        <ScoringChangeConfirm open={asking !== null} onCancel={() => setAsking(null)} onConfirm={() => {const change = asking; setAsking(null); void (change === "table" ? takeFromTable() : save());}} />
    </TaskFold>;
}

// “Hints”: on/off plus the event's price per hint (the catalog sets only the level). Both save at once: a price on
// leaving its field or on Enter, one after another, and nothing is disabled while it runs.
function TaskHints({eventID, attachmentID, challenge, priced, disabled, onSaved, onHintsEnabled}: {
    eventID: string; attachmentID: string; challenge: EventBoardChallenge; priced: boolean; disabled: boolean; onSaved: () => Promise<unknown>; onHintsEnabled: (enabled: boolean) => void;
}) {
    const t = useT()
    const [drafts, setDrafts] = useSessionDraftState<Record<string, string>>(`task-hints-${attachmentID}-${challenge.ID}`, {}, {open: true});
    const queue = useRef(Promise.resolve());
    useDraftDirty(`task-hints-${attachmentID}-${challenge.ID}`, hintCostChanges(challenge.Hints, drafts).length > 0);
    // The typed text gives way to the saved price, unless a newer one has been typed meanwhile.
    const drop = (hintID: string, typed: string) => setDrafts(current => {
        if (current[hintID] !== typed) return current;
        const rest = {...current};
        delete rest[hintID];
        return rest;
    });

    function commit(hint: EventChallengeHint) {
        const typed = drafts[hint.ID];
        if (disabled || typed === undefined || !hintCostDraftValid(typed)) return;
        const changes = hintCostChanges([hint], drafts);
        if (changes.length === 0) {drop(hint.ID, typed); return;}
        queue.current = queue.current.then(async () => {
            try {
                await updateEventChallengeHintCosts(eventID, attachmentID, challenge.ID, changes);
                savedToast(t, "saved.hintCosts");
                await onSaved();
            } catch (error) {toastFailure(error, attachmentActionError(error, t("manage.exercises.hints.saveFailed")));}
            drop(hint.ID, typed);
        });
    }

    return <TaskFold id={`task-hints-${challenge.ID}`} title={t("manage.exercises.hints.title")} summary={String(challenge.Hints.length)}>
        <EventSwitch className="event-manage-form__switch" checked={challenge.HintsEnabled} onCheckedChange={onHintsEnabled} disabled={disabled} label={t("manage.challenges.task.hintsEnabled")} />
        <ol className="event-exercise-hints__list">{challenge.Hints.map((hint, index) => {
            const value = drafts[hint.ID] ?? String(hint.Cost);
            const text = hintPlainText(hint.Text);
            const invalid = !hintCostDraftValid(value);
            return <li className="event-exercise-hints__item" key={hint.ID}>
                <span className="event-exercise-hints__name">{t("manage.exercises.unlocks.hintNumber", {number: index + 1})}<small className="event-exercise-hints__level">{hintLevelLabel(hint.Level)}</small></span>
                {text ? <EventTooltip content={text} className="event-exercise-hints__tip" truncated>{() => <span className="event-exercise-hints__text">{text}</span>}</EventTooltip> : <span className="event-exercise-hints__text">{t("manage.exercises.hints.noText")}</span>}
                {priced && <label className="event-exercise-hints__cost">
                    <span className="event-manage-visually-hidden">{t("manage.exercises.hints.costLabel", {number: index + 1})}</span>
                    <PlainNumberField className="event-manage-input" min={0} max={10000} step={1} value={value} placeholder="0"
                        aria-invalid={invalid} aria-describedby={invalid ? `hint-cost-${hint.ID}-error` : undefined} disabled={disabled}
                        onChange={changeEvent => setDrafts(current => ({...current, [hint.ID]: changeEvent.target.value}))} onBlur={() => commit(hint)}
                        onKeyDown={keyEvent => {
                            if (keyEvent.key === "Enter") {keyEvent.preventDefault(); commit(hint);}
                            if (keyEvent.key === "Escape" && drafts[hint.ID] !== undefined) {keyEvent.preventDefault(); drop(hint.ID, drafts[hint.ID]);}
                        }} />
                    <span className="event-exercise-hints__unit">{t("manage.exercises.hints.points")}</span>
                </label>}
                {priced && invalid && <p id={`hint-cost-${hint.ID}-error`} className="event-manage-validation" role="alert">{t("manage.exercises.hints.invalid")}</p>}
            </li>;
        })}</ol>
    </TaskFold>;
}

// “Attempts”: the task's own limit of wrong flag submissions; empty = the event's value. Saves like the hints switch:
// at once, queued, nothing disabled while it runs.
function TaskAttempts({challenge, eventAttempts, disabled, onMaxAttempts}: {
    challenge: EventBoardChallenge; eventAttempts: number | null; disabled: boolean; onMaxAttempts: (limit: number | null) => void;
}) {
    const t = useT()
    const placeholder = eventAttempts === null ? t("manage.challenges.task.attemptsPlaceholderNone") : t("manage.challenges.task.attemptsPlaceholderLimit", {limit: eventAttempts});
    const limit = challenge.MaxFlagAttempts ?? eventAttempts;
    return <TaskFold id={`task-attempts-${challenge.ID}`} title={t("manage.challenges.task.attemptsTitle")} summary={limit === null ? t("manage.challenges.task.attemptsNone") : String(limit)}>
        <AttemptLimitField id={`task-${challenge.ID}-attempts`} title={t("manage.challenges.task.attemptsLabel")} help={t("manage.challenges.task.attemptsHelp")}
            value={challenge.MaxFlagAttempts} placeholder={placeholder} disabled={disabled} onCommit={onMaxAttempts} />
    </TaskFold>;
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
// expands into “Scoring”, “Hints” and “Attempts”. The eye reads the task; «⋯» corrects it while the event goes on.
// A set is edited, shown and removed as a whole.
export function TaskRow({eventID, attachment, challenge, scoring, lifecycle, stand, canManage, eventAttempts, onSaved, onHintsEnabled, onMaxAttempts}: {
    eventID: string; attachment: EventExerciseAttachment; challenge: EventBoardChallenge; scoring: ManageScoring; lifecycle: ManageLifecycle;
    stand: StandReadiness | null; canManage: boolean; eventAttempts: number | null; onSaved: () => Promise<unknown>;
    onHintsEnabled: (challengeID: string, enabled: boolean) => void; onMaxAttempts: (challengeID: string, limit: number | null) => void;
}) {
    const t = useT()
    const [open, setOpen] = useSessionDraftState(`task-open-${attachment.ID}-${challenge.ID}`, false, {dirty: () => false});
    const toggle = () => setOpen(current => !current);
    const hints = hintIndicator(challenge);
    const line = descriptionFirstLine(challenge.Snapshot.description, challenge.Snapshot.placeholders);
    const panelID = `task-panel-${challenge.ID}`;
    const [reading, setReading] = useState(false);
    const wrong = useWrongMark(eventID, attachment.ID, challenge.ID);
    const readLabel = t("manage.challenges.task.read", {name: challenge.Snapshot.name});
    const answer = challenge.Snapshot.answer;
    // A theory task is only read: nothing to score, hint, retry or correct.
    const kind = taskKind(challenge);
    const practice = kind !== "theory";
    // Only a flag task has a value, priced hints and a limit of attempts.
    const unscored = isUnscoredKind(kind);
    return <li className={`event-task${open ? " is-open" : ""}`}>
        {/* The row toggles the task; its buttons and links keep their own action. */}
        <div className="event-task__row" onClick={clickEvent => {
            // A menu is portalled out of the row and a window stands inside it: their clicks are not the row's.
            const target = clickEvent.target as HTMLElement;
            if (practice && clickEvent.currentTarget.contains(target) && !target.closest("button, a, dialog, .event-task__wrong")) toggle();
        }}>
            {!practice && <span className="event-task__toggle-space" aria-hidden="true" />}
            {practice && <EventTooltip content={t(open ? "manage.challenges.task.collapse" : "manage.challenges.task.expand", {name: challenge.Snapshot.name})} silent>{() => <button type="button" className="event-task__toggle" aria-expanded={open} aria-controls={panelID}
                aria-label={t(open ? "manage.challenges.task.collapse" : "manage.challenges.task.expand", {name: challenge.Snapshot.name})} onClick={toggle}>
                <ChevronRight className="event-task__chevron" size={16} aria-hidden="true" />
            </button>}</EventTooltip>}
            <span className="event-task__text"><EventTooltip content={challenge.Snapshot.name} className="event-task__name-tip" truncated>{() => <strong>{challenge.Snapshot.name}</strong>}</EventTooltip>{line && <span>{line}</span>}</span>
            <span className="event-task__badges">
                {wrong.mark && <WrongMarkSign comment={wrong.mark.Comment} />}
                {hints && <HintMark hints={hints} />}
                {taskBadges(challenge, stand).map(badge => <span key={badge.key} className={`ib-tag ib-tag--sm${badge.tone ? ` ib-tag--${badge.tone}` : ""}`}>{badge.label}</span>)}
            </span>
            <EventTooltip content={t("manage.challenges.task.readTip")} silent>{() => <button type="button" className="ib-icon-btn ib-icon-btn--sm event-task__action" aria-label={readLabel} onClick={() => setReading(true)}>
                <Eye size={16} aria-hidden="true" />
            </button>}</EventTooltip>
            {canManage && <TaskActions eventID={eventID} attachmentID={attachment.ID} challengeID={challenge.ID} name={challenge.Snapshot.name} practice={practice} marked={!!wrong.mark} onUnmark={() => void wrong.unmark()} />}
        </div>
        {reading && <TaskPreviewDialog title={challenge.Snapshot.name} onClose={() => setReading(false)} tasks={[{key: challenge.ID, name: challenge.Snapshot.name, text: challenge.Snapshot.description, placeholders: challenge.Snapshot.placeholders,
            options: [...answer?.options ?? [], ...answer?.left ?? [], ...answer?.right ?? []].map(item => item.text), hints: challenge.Hints}]} />}
        {practice && open && <div className="event-task__panel" id={panelID}>
            {!unscored && <TaskScoring eventID={eventID} attachmentID={attachment.ID} challenge={challenge} scoring={scoring} lifecycle={lifecycle} disabled={!canManage} onSaved={onSaved} />}
            <TaskHints eventID={eventID} attachmentID={attachment.ID} challenge={challenge} priced={!unscored} disabled={!canManage} onSaved={onSaved} onHintsEnabled={enabled => onHintsEnabled(challenge.ID, enabled)} />
            {!unscored && <TaskAttempts challenge={challenge} eventAttempts={eventAttempts} disabled={!canManage} onMaxAttempts={limit => onMaxAttempts(challenge.ID, limit)} />}
        </div>}
    </li>;
}
