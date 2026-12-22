"use client";

import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useRef, useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {isVersionConflict} from "@/api/versionConflict";
import {toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {
    getManageConfig, getManageLifecycle, getManageScoring, manageConfigInput, putManageConfig, putManageScoring,
    type LabPolicy, type ManageConfig, type ManageScoring, type ManageScoringInput,
} from "@/api/manage";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {LabPolicyNumberField} from "@/components/event/manage/LabPolicyNumberField";
import {AttemptLimitField} from "@/components/event/manage/AttemptLimitField";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {useManager} from "@/components/event/manage/ManagerShell";
import {withTimeDecayFloor} from "@/components/event/manage/scoringFloor";
import {EventButton} from "@/components/ui/EventButton";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {t} from "@/i18n/t";
import {MAX_TASK_POINTS, decayOptions, decayProblem, dynamicErrors, dynamicValid, numberOf, staticPointsValid, type ScoringMode} from "./scoringModel";
import "./challengesManage.css";

type Bonus = [number, number, number];
type ScoringDraft = {Mode: ScoringMode; StaticPoints: string; MinPoints: number; MaxPoints: number; FloorAtPercent: number; ForceEventScoring: boolean; BonusOn: boolean; Bonus: Bonus};

// Offered when the bonus is switched on.
const suggestedBonus: Bonus = [10, 5, 3];
// Scoring by order and by time rewards an early solve already: no bonus there.
const bonusModes = (mode: ScoringMode) => mode === 0 || mode === 1;
const percentValid = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100;
const bonusPlaces = ["manage.challenges.scoring.bonusFirst", "manage.challenges.scoring.bonusSecond", "manage.challenges.scoring.bonusThird"] as const;

// An empty field stays empty (NaN) instead of showing NaN.
const shown = (value: number) => Number.isNaN(value) ? "" : value;

function draftOf(value: ManageScoring): ScoringDraft {
    const bonusOn = !!value.FirstSolveBonus?.some(percent => percent > 0);
    return {BonusOn: bonusOn, Bonus: bonusOn ? value.FirstSolveBonus! : suggestedBonus, Mode: value.Mode, StaticPoints: value.StaticPoints === null ? "" : String(value.StaticPoints), MinPoints: value.MinPoints, MaxPoints: value.MaxPoints, FloorAtPercent: value.FloorAtPercent, ForceEventScoring: value.ForceEventScoring};
}

function inputOf(draft: ScoringDraft, persistedStaticPoints: number | null): ManageScoringInput {
    // Dynamic saves retain the stored dormant value; switching modes keeps the unsaved static draft local.
    const raw = draft.StaticPoints.trim();
    // Without the field the server keeps what it has.
    const bonus: Pick<ManageScoringInput, "FirstSolveBonus"> = bonusModes(draft.Mode) ? {FirstSolveBonus: draft.BonusOn ? draft.Bonus : [0, 0, 0]} : {};
    return withTimeDecayFloor({...bonus, Mode: draft.Mode, MinPoints: draft.MinPoints, MaxPoints: draft.MaxPoints, FloorAtPercent: draft.FloorAtPercent, ForceEventScoring: draft.ForceEventScoring, StaticPoints: draft.Mode !== 0 ? persistedStaticPoints : raw === "" ? null : Number(raw)});
}

// Draft retention includes inactive input; the Save button separately compares only request payloads.
function scoringDraftNeedsRetention(draft: ScoringDraft, saved: ManageScoring): boolean {
    const original = draftOf(saved);
    const dormantInputChanged = draft.Mode !== 0 && draft.StaticPoints !== original.StaticPoints;
    return dormantInputChanged || JSON.stringify(inputOf(draft, saved.StaticPoints)) !== JSON.stringify(inputOf(original, saved.StaticPoints));
}

const chargeModes = () => ([
    {value: "reward", label: t("manage.board.charge.reward"), note: t("manage.board.charge.rewardNote")},
    {value: "balance", label: t("manage.board.charge.balance"), note: t("manage.board.charge.balanceNote")},
] as const);

const revealModes = () => ([
    {value: "all_ready", label: t("manage.challenges.reveal.allReady"), note: t("manage.challenges.reveal.allReadyNote")},
    {value: "as_ready", label: t("manage.challenges.reveal.asReady"), note: t("manage.challenges.reveal.asReadyNote")},
] as const);

// “Settings” of the challenges group: event scoring (“Scoring”),
// hints and what the board shows.
export function ChallengeSettings() {
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const scoring = useQuery({queryKey: ["event-management-scoring", eventID], queryFn: () => getManageScoring(eventID), refetchOnWindowFocus: false});
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false});
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const [edit, setEdit] = useSessionDraftState<{eventID: string; value: ScoringDraft} | null>("challenge-scoring", null, {reconcile: true, dirty: current => !scoring.data ? undefined : !!current && scoringDraftNeedsRetention(current.value, scoring.data)});
    const [saving, setSaving] = useState(false);
    // Config saves run one after another; the controls never wait for them.
    const configQueue = useRef<Promise<void>>(Promise.resolve());
    const configVersion = useRef(0);
    const latestConfig = useRef<ManageConfig | undefined>(undefined);
    // The newest choice queued when someone else's write was met: everything up to it was made on the old values.
    const lostConfig = useRef(0);

    if (scoring.isPending || lifecycle.isPending || config.isPending) return <EventLoading event={event} />;
    if (!scoring.data || !lifecycle.data || !config.data) return <EventLoadError message={t("manage.challenges.settings.loadFailed")} error={scoring.error ?? lifecycle.error ?? config.error} onRetry={() => {void scoring.refetch(); void lifecycle.refetch(); void config.refetch();}} />;

    const persistedStaticPoints = scoring.data.StaticPoints;
    const original = draftOf(scoring.data);
    const value = edit?.eventID === eventID ? edit.value : original;
    const dirty = JSON.stringify(inputOf(value, persistedStaticPoints)) !== JSON.stringify(inputOf(original, persistedStaticPoints));
    const dynamic = value.Mode !== 0;
    const problem = dynamic ? decayProblem(value.Mode, lifecycle.data) : "";
    // An older backend sends no percents: nothing to set.
    const bonusOffered = !!scoring.data.FirstSolveBonus && bonusModes(value.Mode);
    const bonusValid = !bonusOffered || !value.BonusOn || value.Bonus.every(percentValid);
    const valid = (dynamic ? dynamicValid(value) : staticPointsValid(value.StaticPoints, true)) && bonusValid;
    const errors = dynamic ? dynamicErrors(value) : {max: "", min: "", floor: ""};
    const disabled = !canManage;
    // The mode cannot change once the event has started (the backend answers 400 then).
    const revealLocked = lifecycle.data.Status === "started" || lifecycle.data.Status === "finished" || lifecycle.data.Status === "withdrawn";
    const update = (patch: Partial<ScoringDraft>) => setEdit({eventID, value: {...value, ...patch}});

    async function save(submitEvent: FormEvent<HTMLFormElement>) {
        submitEvent.preventDefault();
        if (!dirty || !valid || problem || disabled || saving) return;
        setSaving(true);
        try {
            queryClient.setQueryData(["event-management-scoring", eventID], await putManageScoring(eventID, inputOf(value, persistedStaticPoints)));
            setEdit(current => current?.value === value ? null : current);
            toast.success(t("manage.challenges.scoring.saved"));
        } catch (failure) {
            if (isVersionConflict(failure)) toastConflict(t("manage.settingsConflict"), () => {setEdit(null); void scoring.refetch();});
            else toastFailure(failure, t("manage.challenges.scoring.saveFailed"));
        }
        finally {setSaving(false);}
    }

    function saveConfig(patch: Partial<Pick<ManageConfig, "ShowDifficulty" | "HintsDisabled" | "HintChargeMode" | "TaskRevealMode" | "MaxFlagAttempts" | "LabPolicy">>) {
        if (!config.data || !canManage) return;
        const key = ["event-management-config", eventID];
        // Capture each complete desired config before queuing; failures cannot lose a newer choice.
        const version = ++configVersion.current;
        const current = queryClient.getQueryData<ManageConfig>(key);
        if (!current) return;
        const wanted = {...current, ...patch};
        latestConfig.current = wanted;
        queryClient.setQueryData(key, wanted);
        configQueue.current = configQueue.current.then(async () => {
            if (version <= lostConfig.current) return;
            try {
                const saved = await putManageConfig(eventID, manageConfigInput(wanted));
                const shown = queryClient.getQueryData<ManageConfig>(key);
                if (version === configVersion.current && JSON.stringify(shown) === JSON.stringify(wanted) && JSON.stringify(saved) !== JSON.stringify(shown)) queryClient.setQueryData(key, saved);
            } catch (failure) {
                if (isVersionConflict(failure)) {
                    lostConfig.current = configVersion.current;
                    await queryClient.invalidateQueries({queryKey: key, exact: true});
                    toastFailure(failure, t("manage.settingsConflict"));
                    return;
                }
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                if (version !== configVersion.current && latestConfig.current) queryClient.setQueryData(key, latestConfig.current);
                toastFailure(failure, t("manage.board.saveFailed"));
            }
        });
    }

    function savePolicy(patch: Partial<LabPolicy>) {
        const policy = queryClient.getQueryData<ManageConfig>(["event-management-config", eventID])?.LabPolicy;
        if (policy) saveConfig({LabPolicy: {...policy, ...patch}});
    }

    return <div className="event-manage-settings event-manage-general event-challenge-settings">
        <header className="event-manage-heading"><div><h1>{t("manage.nav.challengeSettings")}</h1><p>{t("manage.challenges.settings.subtitle")}</p></div></header>
        <form className="event-manage-section" aria-labelledby="scoring-title" onSubmit={save}>
            <div className="event-manage-section__head"><h2 id="scoring-title">{t("manage.challenges.scoring.title")}</h2><p>{t("manage.challenges.scoring.subtitle")}</p></div>
            <fieldset className="event-challenge-settings__kind" disabled={disabled}>
                <legend className="event-manage-visually-hidden">{t("manage.challenges.scoring.kind")}</legend>
                <div className="event-manage-choice-group">
                    <label><input type="radio" name="scoring-kind" checked={!dynamic} onChange={() => update({Mode: 0})} /><span><strong>{t("manage.challenges.scoring.static")}</strong><small>{t("manage.challenges.scoring.staticNote")}</small></span></label>
                    <label><input type="radio" name="scoring-kind" checked={dynamic} onChange={() => update({Mode: 1, MinPoints: value.MinPoints || 100, MaxPoints: value.MaxPoints || 500, FloorAtPercent: value.FloorAtPercent || 50})} /><span><strong>{t("manage.challenges.scoring.dynamic")}</strong><small>{t("manage.challenges.scoring.dynamicNote")}</small></span></label>
                </div>
            </fieldset>
            {!dynamic && <div className="event-challenge-settings__fields">
                <div className="event-manage-field"><ManageFieldLabel htmlFor="static-points" title={t("manage.challenges.scoring.staticPoints")} help={t("manage.challenges.scoring.staticPointsHelp")} required />
                    <input id="static-points" className="event-manage-input" type="number" inputMode="numeric" min={1} max={MAX_TASK_POINTS} step={1} required value={value.StaticPoints} aria-invalid={!staticPointsValid(value.StaticPoints, true)} aria-describedby={!staticPointsValid(value.StaticPoints, true) ? "static-points-error" : undefined} onChange={changeEvent => update({StaticPoints: changeEvent.target.value})} disabled={disabled} />
                    {!staticPointsValid(value.StaticPoints, true) && <p className="event-manage-validation" id="static-points-error" role="alert">{t("manage.challenges.scoring.staticInvalid", {max: MAX_TASK_POINTS})}</p>}</div>
            </div>}
            {dynamic && <div className="event-challenge-settings__fields">
                <div className="event-manage-field"><ManageFieldLabel title={t("manage.challenges.scoring.decay")} help={t("manage.scoring.modeHelp")} />
                    <EventSelect ariaLabel={t("manage.challenges.scoring.decay")} value={String(value.Mode)} options={decayOptions()} onValueChange={mode => update({Mode: Number(mode) as ScoringMode})} disabled={disabled} /></div>
                <div className={value.Mode === 3 ? "event-manage-fields-two" : "event-manage-fields-three"}>
                    <div className="event-manage-field"><ManageFieldLabel htmlFor="score-max" title={t("manage.scoring.max")} help={t("manage.scoring.maxHelp")} required />
                        <input id="score-max" className="event-manage-input" type="number" min={1} max={MAX_TASK_POINTS} step={1} required value={shown(value.MaxPoints)} aria-invalid={!!errors.max} aria-describedby={errors.max ? "score-max-error" : undefined} onChange={changeEvent => update({MaxPoints: numberOf(changeEvent.target.value)})} disabled={disabled} />
                        {errors.max && <p className="event-manage-validation" id="score-max-error" role="alert">{errors.max}</p>}</div>
                    <div className="event-manage-field"><ManageFieldLabel htmlFor="score-min" title={t("manage.scoring.min")} help={t("manage.scoring.minHelp")} required />
                        <input id="score-min" className="event-manage-input" type="number" min={0} max={MAX_TASK_POINTS} step={1} required value={shown(value.MinPoints)} aria-invalid={!!errors.min} aria-describedby={errors.min ? "score-min-error" : undefined} onChange={changeEvent => update({MinPoints: numberOf(changeEvent.target.value)})} disabled={disabled} />
                        {errors.min && <p className="event-manage-validation" id="score-min-error" role="alert">{errors.min}</p>}</div>
                    {value.Mode !== 3 && <div className="event-manage-field"><ManageFieldLabel htmlFor="score-floor" title={t("manage.scoring.floor")} help={t("manage.scoring.floorHelp")} required />
                        <input id="score-floor" className="event-manage-input" type="number" min={1} max={100} step={1} required value={shown(value.FloorAtPercent)} aria-invalid={!!errors.floor} aria-describedby={errors.floor ? "score-floor-error" : undefined} onChange={changeEvent => update({FloorAtPercent: numberOf(changeEvent.target.value)})} disabled={disabled} />
                        {errors.floor && <p className="event-manage-validation" id="score-floor-error" role="alert">{errors.floor}</p>}</div>}
                </div>
            </div>}
            {bonusOffered && <div className="event-challenge-settings__force">
                <EventSwitch className="event-manage-form__switch" checked={value.BonusOn} onCheckedChange={checked => update({BonusOn: checked})} disabled={disabled} label={t("manage.challenges.scoring.bonus")} />
                <p>{t("manage.challenges.scoring.bonusNote")}</p>
            </div>}
            {bonusOffered && value.BonusOn && <div className="event-manage-fields-three">
                {bonusPlaces.map((label, place) => {
                    const invalid = !percentValid(value.Bonus[place]);
                    const field = `score-bonus-${place + 1}`;
                    return <div className="event-manage-field" key={label}><ManageFieldLabel htmlFor={field} title={t(label)} required />
                        <input id={field} className="event-manage-input" type="number" inputMode="numeric" min={0} max={100} step={1} required value={shown(value.Bonus[place])} aria-invalid={invalid} aria-describedby={invalid ? `${field}-error` : undefined}
                            onChange={changeEvent => update({Bonus: value.Bonus.map((percent, i) => i === place ? numberOf(changeEvent.target.value) : percent) as Bonus})} disabled={disabled} />
                        {invalid && <p className="event-manage-validation" id={`${field}-error`} role="alert">{t("manage.challenges.scoring.bonusInvalid")}</p>}</div>;
                })}
            </div>}
            {problem && <p className="event-manage-feedback event-manage-feedback--error" role="alert">{problem}</p>}
            <div className="event-challenge-settings__force">
                <EventSwitch className="event-manage-form__switch" checked={value.ForceEventScoring} onCheckedChange={checked => update({ForceEventScoring: checked})} disabled={disabled} label={t("manage.challenges.scoring.force")} />
                <p>{t("manage.challenges.scoring.forceNote")}</p>
            </div>
            <div className="event-manage-savebar"><EventButton saveDirty={dirty} className="ib-btn ib-btn--primary" type="submit" disabled={disabled || saving || !valid || !!problem} busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton></div>
        </form>
        {config.data.LabPolicy && <section className="event-manage-section" aria-labelledby="lab-policy-title">
            <div className="event-manage-section__head"><h2 id="lab-policy-title">{t("manage.labs.policy.title")}</h2><p>{t("manage.labs.policy.help")}</p></div>
            <div className="event-manage-field"><ManageFieldLabel title={t("manage.labs.policy.snapshot")} help={t("manage.labs.policy.snapshotHelp")} />
                <EventSelect ariaLabel={t("manage.labs.policy.snapshot")} value={config.data.LabPolicy.SnapshotMode}
                    options={[{value: "skip", label: t("manage.labs.policy.skip")}, {value: "required", label: t("manage.labs.policy.required")}]}
                    disabled={!canManage} onValueChange={mode => savePolicy({SnapshotMode: mode as "skip" | "required"})} />
            </div>
            {/* Labs live only until the reservation window ends: no retention setting (the policy keeps the server's value). */}
            <LabPolicyNumberField id="lab-active-limit" title={t("manage.labs.policy.activeLimit")} value={config.data.LabPolicy.MaxActiveLabsPerTeam}
                min={1} max={1000} nullable placeholder={t("manage.labs.policy.unlimited")} disabled={!canManage}
                onCommit={limit => savePolicy({MaxActiveLabsPerTeam: limit})} />
        </section>}
        <section className="event-manage-section" aria-labelledby="attempts-title">
            <div className="event-manage-section__head"><h2 id="attempts-title">{t("manage.challenges.attempts.title")}</h2><p>{t("manage.challenges.attempts.subtitle")}</p></div>
            <AttemptLimitField id="max-flag-attempts" title={t("manage.challenges.attempts.label")} help={t("manage.challenges.attempts.help")} value={config.data.MaxFlagAttempts}
                placeholder={t("manage.challenges.attempts.placeholder")} disabled={!canManage} onCommit={limit => saveConfig({MaxFlagAttempts: limit})} />
        </section>
        <section className="event-manage-section" aria-labelledby="reveal-title">
            <div className="event-manage-section__head"><h2 id="reveal-title">{t("manage.challenges.reveal.title")}</h2><p>{t("manage.challenges.reveal.subtitle")}</p></div>
            <fieldset className="event-hint-charge" disabled={!canManage || revealLocked}>
                <legend className="event-manage-visually-hidden">{t("manage.challenges.reveal.title")}</legend>
                <div className="event-manage-choice-group">{revealModes().map(mode => <label key={mode.value}><input type="radio" name="task-reveal-mode" value={mode.value} checked={config.data.TaskRevealMode === mode.value} onChange={() => void saveConfig({TaskRevealMode: mode.value})} /><span><strong>{mode.label}</strong><small>{mode.note}</small></span></label>)}</div>
            </fieldset>
            {revealLocked && <p className="event-manage-feedback" role="status">{t("manage.challenges.reveal.locked")}</p>}
        </section>
        <section className="event-manage-section" aria-labelledby="hints-title">
            <div className="event-manage-section__head"><h2 id="hints-title">{t("manage.challenges.hints.title")}</h2><p>{t("manage.challenges.hints.subtitle")}</p></div>
            <div className="event-challenge-settings__switch">
                <EventSwitch className="event-manage-form__switch" checked={!config.data.HintsDisabled} disabled={!canManage} onCheckedChange={checked => void saveConfig({HintsDisabled: !checked})} label={t("manage.challenges.hints.enable")} />
                <p>{t("manage.challenges.hints.enableNote")}</p>
            </div>
            {!config.data.HintsDisabled && <fieldset className="event-hint-charge" disabled={!canManage}>
                <legend>{t("manage.board.chargeLegend")}</legend>
                <div className="event-manage-choice-group">{chargeModes().map(mode => <label key={mode.value}><input type="radio" name="hint-charge-mode" value={mode.value} checked={config.data.HintChargeMode === mode.value} onChange={() => void saveConfig({HintChargeMode: mode.value})} /><span><strong>{mode.label}</strong><small>{mode.note}</small></span></label>)}</div>
            </fieldset>}
        </section>
        <section className="event-manage-section" aria-labelledby="board-title">
            <div className="event-manage-section__head"><h2 id="board-title">{t("manage.challenges.display.title")}</h2><p>{t("manage.board.subtitle")}</p></div>
            <EventSwitch className="event-manage-form__switch" checked={config.data.ShowDifficulty} disabled={!canManage} onCheckedChange={checked => void saveConfig({ShowDifficulty: checked})} label={t("manage.board.showDifficulty")} />
        </section>
    </div>;
}
