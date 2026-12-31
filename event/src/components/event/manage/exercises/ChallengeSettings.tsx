"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import {EventButton} from "@/components/ui/EventButton";
import {CancelChanges} from "@ui/page/CancelChanges";
import {savedToast} from "@/components/ui/feedback";
import {PageName} from "@/components/event/manage/PageLine";
import { useT } from "@/i18n/useT"
import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useRef, useState, type FormEvent, type KeyboardEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {isVersionConflict} from "@/api/versionConflict";
import {ApiErrorCode, apiErrorText} from "@/api/apiErrors";
import {toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {
    getManageConfig, getManageLifecycle, getManageScoring, manageConfigInput, putManageConfig, putManageScoring, POINTS_LEVELS,
    type LabPolicy, type ManageConfig, type ManageScoring, type ManageScoringInput, type PointsTable,
} from "@/api/manage";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {LabPolicyNumberField} from "@/components/event/manage/LabPolicyNumberField";
import {AttemptLimitField} from "@/components/event/manage/AttemptLimitField";
import {ManageFieldHelp, ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {FormCard} from "@ui/page/FormPage";
import {HintsSwitch} from "./HintsSwitch";
import {DecayProblem, useDecayParts} from "./DecayProblem";
import {ChevronUp, Lightbulb, Pencil, RotateCw, Server, Trophy} from "lucide-react";
import {DynamicPointsPicture, FixedPointsPicture, HintBalancePicture, HintRewardPicture} from "@ui/format-pictures/FormatPictures";
import {ChoiceTiles} from "@/components/event/manage/ChoiceTiles";
import {Seg} from "@/components/event/manage/Seg";
import {useManager} from "@/components/event/manage/ManagerShell";
import {withTimeDecayFloor} from "@/components/event/manage/scoringFloor";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {t} from "@/i18n/t";
import {decayOptions, decayProblem, dynamicErrors, dynamicValid, numberOf, type ScoringMode} from "./scoringModel";
import {PointsTableFields, tableValid} from "./PointsTableFields";
import {ScoringChangeConfirm, recomputesResults} from "./ScoringChangeConfirm";
import {FirstSolveBonusFields, bonusDraftOf, bonusInputOf, bonusOffered, bonusValid, type BonusDraft} from "./FirstSolveBonusFields";
import "./challengesManage.css";
import "./scoring.css";
import {taskDifficultyKey} from "@ui/difficulty/difficulty";

const isDecayRefusal = (failure: unknown) => {
    const code = (failure as {code?: unknown} | null)?.code;
    return code === ApiErrorCode.EventScoringNeedsPartEnd || code === ApiErrorCode.EventScoringNeedsLockedJoin;
};

type ScoringDraft = {Mode: ScoringMode; MinPercent: number; FloorAtPercent: number; ForceEventScoring: boolean; PointsByDifficulty: PointsTable; Bonus: BonusDraft};

// An empty field stays empty (NaN) instead of showing NaN.
const shown = (value: number) => Number.isNaN(value) ? "" : value;

function draftOf(value: ManageScoring): ScoringDraft {
    return {Bonus: bonusDraftOf(value), Mode: value.Mode, MinPercent: value.MinPercent, FloorAtPercent: value.FloorAtPercent, ForceEventScoring: value.ForceEventScoring, PointsByDifficulty: value.PointsByDifficulty};
}

// Static scoring keeps the saved dynamic numbers; the unsaved ones stay in the local draft.
function inputOf(draft: ScoringDraft, saved: ManageScoring): ManageScoringInput {
    const dynamic = draft.Mode !== 0;
    return withTimeDecayFloor({...bonusInputOf(draft.Bonus, draft.Mode), Mode: draft.Mode, MinPercent: dynamic ? draft.MinPercent : saved.MinPercent,
        FloorAtPercent: dynamic ? draft.FloorAtPercent : saved.FloorAtPercent, ForceEventScoring: draft.ForceEventScoring, PointsByDifficulty: draft.PointsByDifficulty});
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
type ScoringPart = "main" | "bonus";
// What the toast names for each setting of the tasks that saves itself.
const configWhat = {ShowDifficulty: "saved.difficulty", HintChargeMode: "saved.hintCharge", TaskRevealMode: "saved.reveal", MaxFlagAttempts: "saved.attempts", LabPolicy: "saved.standRules"} as const;

export function ChallengeSettings() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const scoring = useQuery({queryKey: ["event-management-scoring", eventID], queryFn: () => getManageScoring(eventID), refetchOnWindowFocus: false});
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false});
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const [edit, setEdit] = useSessionDraftState<{eventID: string; value: ScoringDraft} | null>("challenge-scoring-table", null, {reconcile: true, dirty: current => !scoring.data ? undefined : !!current && JSON.stringify(current.value) !== JSON.stringify(draftOf(scoring.data))});
    // A change of the scoring that waits for the answer to «Change the scoring?».
    const [confirming, setConfirming] = useState<{next: ScoringDraft; part: ScoringPart} | null>(null);
    // The group of the scoring that is being saved.
    const [saving, setSaving] = useState<ScoringPart | null>(null);
    const parts = useDecayParts(eventID);
    // A way that cannot run yet: shown with its reason, never sent and not remembered; the saved one stays in force.
    const [blocked, setBlocked] = useState<ScoringMode | null>(null);
    // The points table stands folded into one line until it is opened.
    const [opened, setOpened] = useState(false);
    // Config saves run one after another; the controls never wait for them.
    const configQueue = useRef<Promise<void>>(Promise.resolve());
    const configVersion = useRef(0);
    const latestConfig = useRef<ManageConfig | undefined>(undefined);
    // The newest choice queued when someone else's write was met: everything up to it was made on the old values.
    const lostConfig = useRef(0);

    if (scoring.isPending || lifecycle.isPending || config.isPending || parts.isPending) return <EventLoading event={event} />;
    if (!scoring.data || !lifecycle.data || !config.data) return <EventLoadError message={t("manage.challenges.settings.loadFailed")} error={scoring.error ?? lifecycle.error ?? config.error} onRetry={() => {void scoring.refetch(); void lifecycle.refetch(); void config.refetch();}} />;

    const saved = scoring.data;
    const original = draftOf(saved);
    const value = edit?.eventID === eventID ? edit.value : original;
    const problemOf = (mode: ScoringMode) => decayProblem(mode, lifecycle.data, parts.data);
    const mode = blocked !== null && problemOf(blocked) ? blocked : value.Mode;
    const dynamic = mode !== 0;
    // What the tile of the dynamic scoring shows while the fixed one is chosen: the saved way, else the usual one.
    const way = (mode || saved.Mode || 1) as 1 | 2 | 3;
    const problem = dynamic ? problemOf(mode) : "";
    const bonusShown = bonusOffered(saved, value.Mode);
    const errors = dynamic ? dynamicErrors({...value, Mode: mode}) : {min: "", floor: ""};
    const disabled = !canManage;
    // The reveal mode is locked once the event has started (the backend refuses a change then).
    const started = lifecycle.data.Status === "started" || lifecycle.data.Status === "finished" || lifecycle.data.Status === "withdrawn";
    // The scoring fields belong together and change the results: the person saves them, in two groups — how points are
    // counted (with the table), and the bonus for the first solves. The cards below save each choice by itself.
    const scoringPart = (draft: ScoringDraft, part: ScoringPart): ScoringDraft => part === "bonus" ? {...original, Bonus: draft.Bonus} : {...draft, Bonus: original.Bonus};
    const changedPart = (part: ScoringPart) => JSON.stringify(inputOf(scoringPart(value, part), saved)) !== JSON.stringify(inputOf(original, saved));
    const validPart = (part: ScoringPart) => {
        const next = scoringPart(value, part);
        return part === "bonus" ? !bonusOffered(saved, next.Mode) || bonusValid(next.Bonus)
            : tableValid(next.PointsByDifficulty) && (next.Mode === 0 || dynamicValid(next) && !problemOf(next.Mode));
    };
    function commit(part: ScoringPart) {
        if (!canManage || saving || !changedPart(part) || !validPart(part)) return;
        const change = {next: scoringPart(value, part), part};
        if (recomputesResults(lifecycle.data!)) setConfirming(change);
        else store(change);
    }
    const update = (patch: Partial<ScoringDraft>) => setEdit({eventID, value: {...value, ...patch}});
    const discard = (part: ScoringPart) => {
        if (part === "main") setBlocked(null);
        const rest = part === "bonus" ? {...value, Bonus: original.Bonus} : {...original, Bonus: value.Bonus};
        setEdit(JSON.stringify(rest) === JSON.stringify(original) ? null : {eventID, value: rest});
    };
    const actions = (part: ScoringPart) => (changedPart(part) || saving === part) && <div className="event-scoring__save">
        <CancelChanges dirty disabled={!!saving} onCancel={() => discard(part)} />
        <EventButton className="ib-btn ib-btn--primary" type="button" disabled={disabled || !!saving || !validPart(part)} busy={saving === part} busyLabel={t("common.busy.saving")} onClick={() => commit(part)}>{t("common.save")}</EventButton>
    </div>;
    function chooseMode(next: ScoringMode) {
        if (next !== 0 && problemOf(next)) {setBlocked(next); return;}
        setBlocked(null);
        update(next === 0 ? {Mode: 0} : {Mode: next, FloorAtPercent: value.FloorAtPercent || 50});
    }
    // Enter in a field of a group saves that group.
    const saves = (part: ScoringPart) => ({
        onSubmit: (event: FormEvent) => {event.preventDefault(); commit(part);},
        onKeyDown: (event: KeyboardEvent) => {if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type === "number") {event.preventDefault(); commit(part);}},
    });

    function confirmChange() {
        const change = confirming;
        setConfirming(null);
        if (change) store(change);
    }

    async function store({next, part}: {next: ScoringDraft; part: ScoringPart}) {
        const key = ["event-management-scoring", eventID];
        const before = queryClient.getQueryData<ManageScoring>(key) ?? saved;
        setSaving(part);
        try {
            const stored = await putManageScoring(eventID, inputOf(next, before));
            queryClient.setQueryData(key, stored);
            savedToast(t, "saved.scoring");
            // A new table rewrites the points of the tasks: re-read the boards that show them, also the ones not open now,
            // so that the task list opened next has the new values.
            if (POINTS_LEVELS.some(level => stored.PointsByDifficulty[level] !== before.PointsByDifficulty[level])) {
                for (const queryKey of [["event-exercise-boards", eventID], ["event-moderators-board", eventID]]) void queryClient.invalidateQueries({queryKey, refetchType: "all"});
            }
            // What was saved now reads as the server holds it; what was typed meanwhile, and the other group, stays.
            const kept = draftOf(stored);
            setEdit(current => {
                if (!current || JSON.stringify(scoringPart(current.value, part)) !== JSON.stringify(next)) return current;
                const rest = part === "bonus" ? {...current.value, Bonus: kept.Bonus} : {...kept, Bonus: current.value.Bonus};
                return JSON.stringify(rest) === JSON.stringify(kept) ? null : {...current, value: rest};
            });
        } catch (failure) {
            if (isVersionConflict(failure)) toastConflict(t("manage.settingsConflict"), () => {setEdit(null); void scoring.refetch();});
            else if (isDecayRefusal(failure)) {
                // Something changed since the page was read: say why at the field, with the fresh schedule.
                setBlocked(next.Mode);
                void lifecycle.refetch(); void parts.refetch();
                toastFailure(failure, apiErrorText(failure, t("manage.challenges.scoring.saveFailed")));
            } else toastFailure(failure, t("manage.challenges.scoring.saveFailed"));
        } finally {setSaving(null);}
    }

    function saveConfig(patch: Partial<Pick<ManageConfig, "ShowDifficulty" | "HintChargeMode" | "TaskRevealMode" | "MaxFlagAttempts" | "LabPolicy">>) {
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
                savedToast(t, configWhat[Object.keys(patch)[0] as keyof typeof configWhat]);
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

    const tableTitle = t(dynamic ? "manage.challenges.scoring.tableMaximum" : "manage.challenges.scoring.table");
    // A value that cannot be saved is never folded away.
    const tableOpen = opened || !tableValid(value.PointsByDifficulty);
    const decayFields = <div className="event-scoring__decay">
        <div className="event-manage-field"><ManageFieldLabel title={t("manage.challenges.scoring.decay")} help={t("manage.scoring.modeHelp")} />
            <EventSelect ariaLabel={t("manage.challenges.scoring.decay")} invalid={!!problem} describedBy={problem ? "score-decay-problem" : undefined} value={String(mode)} options={decayOptions()} onValueChange={next => chooseMode(Number(next) as ScoringMode)} disabled={disabled} />
            <DecayProblem id={"score-decay-problem"} text={problem} /></div>
        <div className="event-manage-field"><ManageFieldLabel htmlFor="score-min" title={t("manage.scoring.minPercent")} help={t("manage.scoring.minPercentHelp")} required />
            <PlainNumberField id="score-min" className="event-manage-input" min={0} max={100} step={1} required value={shown(value.MinPercent)} aria-invalid={!!errors.min} aria-describedby={errors.min ? "score-min-error" : undefined} onChange={changeEvent => update({MinPercent: numberOf(changeEvent.target.value)})} disabled={disabled} />
            {errors.min && <p className="event-manage-validation" id="score-min-error" role="alert">{errors.min}</p>}</div>
        {mode !== 3 && <div className="event-manage-field"><ManageFieldLabel htmlFor="score-floor" title={t("manage.scoring.floor")} help={t("manage.scoring.floorHelp")} required />
            <PlainNumberField id="score-floor" className="event-manage-input" min={1} max={100} step={1} required value={shown(value.FloorAtPercent)} aria-invalid={!!errors.floor} aria-describedby={errors.floor ? "score-floor-error" : undefined} onChange={changeEvent => update({FloorAtPercent: numberOf(changeEvent.target.value)})} disabled={disabled} />
            {errors.floor && <p className="event-manage-validation" id="score-floor-error" role="alert">{errors.floor}</p>}</div>}
    </div>;

    return <div className="event-manage-settings event-scoring">
        <PageName>{t("manage.nav.challengeSettings")}</PageName>
        <FormCard title={t("manage.challenges.scoring.kindTitle")}>
            <form method="post" className="event-scoring__kind" aria-label={t("manage.challenges.scoring.kind")} {...saves("main")}>
                <ChoiceTiles legend={t("manage.challenges.scoring.kind")} value={dynamic ? "dynamic" : "static"} disabled={disabled}
                    onChange={kind => chooseMode(kind === "static" ? 0 : (saved.Mode || 1) as ScoringMode)}
                    options={[
                        {value: "static", label: t("manage.challenges.scoring.static"), line: t("manage.challenges.scoring.staticNote"), picture: <FixedPointsPicture />},
                        {value: "dynamic", label: t("manage.challenges.scoring.dynamic"), line: t(`manage.challenges.scoring.wayNote.${way}`), picture: <DynamicPointsPicture way={way} />, more: decayFields},
                    ]} />
            </form>
        </FormCard>
        {tableOpen ? <FormCard title={tableTitle} actions={<button type="button" className="ib-icon-btn ib-icon-btn--sm" aria-expanded="true" aria-label={t("manage.challenges.scoring.foldTable")} disabled={!tableValid(value.PointsByDifficulty)} onClick={() => setOpened(false)}><ChevronUp size={16} aria-hidden="true" /></button>}>
            <form method="post" className="event-scoring__points" aria-label={tableTitle} {...saves("main")}>
                <PointsTableFields title={tableTitle} table={value.PointsByDifficulty} onChange={PointsByDifficulty => update({PointsByDifficulty})} disabled={disabled} />
                <div className="event-scoring__force">
                    <EventSwitch checked={value.ForceEventScoring} onCheckedChange={checked => update({ForceEventScoring: checked})} disabled={disabled} label={t("manage.challenges.scoring.force")} />
                    <ManageFieldHelp title={t("manage.challenges.scoring.force")} help={t("manage.challenges.scoring.forceNote")} />
                </div>
            </form>
        </FormCard> : <section className="ib-form-card event-scoring__fold">
            {/* The press on any place of the row opens the table: the button covers it. */}
            <h2 className="ib-form-card__title"><button type="button" aria-expanded="false" onClick={() => setOpened(true)}>{tableTitle}</button></h2>
            <dl>{POINTS_LEVELS.map(level => <div key={level}><dt>{t(taskDifficultyKey(level))}</dt><dd className="ib-num">{value.PointsByDifficulty[level]}</dd></div>)}</dl>
            <Pencil size={16} aria-hidden="true" className="event-scoring__pencil" />
        </section>}
        {actions("main")}
        <div className="event-scoring__rules">
            <FormCard title={<><Lightbulb size={16} aria-hidden="true" />{t("manage.challenges.hints.title")}</>}
                actions={<HintsSwitch eventID={eventID} running={lifecycle.data.Status === "started"} canManage={canManage}
                    onSwitched={() => queryClient.invalidateQueries({queryKey: ["event-exercise-boards", eventID], refetchType: "all"})} />}>
                <span className="event-scoring__legend">{t("manage.board.chargeLegend")}</span>
                <ChoiceTiles legend={t("manage.board.chargeLegend")} value={config.data.HintChargeMode} disabled={!canManage} onChange={mode => saveConfig({HintChargeMode: mode})}
                    options={chargeModes().map(mode => ({value: mode.value, label: mode.label, line: mode.note, picture: mode.value === "reward" ? <HintRewardPicture /> : <HintBalancePicture />}))} />
            </FormCard>
            <div className="event-scoring__column">
                <FormCard title={<><RotateCw size={16} aria-hidden="true" />{t("manage.challenges.attempts.title")}</>}>
                    <div className="event-scoring__attempts"><AttemptLimitField id="max-flag-attempts" title={t("manage.challenges.attempts.label")} help={t("manage.challenges.attempts.help")} value={config.data.MaxFlagAttempts}
                        placeholder={t("manage.challenges.attempts.placeholder")} disabled={!canManage} onCommit={limit => saveConfig({MaxFlagAttempts: limit})} /></div>
                </FormCard>
                {bonusShown && <FormCard title={<><Trophy size={16} aria-hidden="true" />{t("manage.challenges.scoring.bonus")}</>} help={t(value.Bonus.on ? "manage.challenges.scoring.bonusNote" : "manage.challenges.scoring.bonusOff")}
                    actions={<EventSwitch checked={value.Bonus.on} disabled={disabled} ariaLabel={t("manage.challenges.scoring.bonus")} onCheckedChange={on => update({Bonus: {...value.Bonus, on}})} />}>
                    <form method="post" className="event-scoring__bonus" aria-label={t("manage.challenges.scoring.bonus")} {...saves("bonus")}>
                        <FirstSolveBonusFields draft={value.Bonus} onChange={Bonus => update({Bonus})} disabled={disabled} />
                    </form>
                    {actions("bonus")}
                </FormCard>}
            </div>
        </div>
        {/* Every setting of the stands in one place, and only for an event that may use them. */}
        {config.data.InfrastructureAllowed && <FormCard title={<><Server size={16} aria-hidden="true" />{t("manage.labs.policy.title")}</>}>
            <div className="event-scoring__stands">
                <div className="event-manage-field"><ManageFieldLabel title={t("manage.challenges.reveal.title")} help={started ? `${t("manage.challenges.reveal.help")} ${t("manage.challenges.reveal.locked")}` : t("manage.challenges.reveal.help")} />
                    <Seg label={t("manage.challenges.reveal.title")} value={config.data.TaskRevealMode} disabled={!canManage || started} onChange={mode => saveConfig({TaskRevealMode: mode})}
                        options={revealModes().map(mode => ({value: mode.value, label: mode.label}))} /></div>
                {config.data.LabPolicy && <>
                    <div className="event-manage-field"><ManageFieldLabel title={t("manage.labs.policy.snapshot")} help={t("manage.labs.policy.snapshotHelp")} />
                        <EventSelect ariaLabel={t("manage.labs.policy.snapshot")} value={config.data.LabPolicy.SnapshotMode}
                            options={[{value: "skip", label: t("manage.labs.policy.skip")}, {value: "required", label: t("manage.labs.policy.required")}]}
                            disabled={!canManage} onValueChange={mode => savePolicy({SnapshotMode: mode as "skip" | "required"})} />
                    </div>
                    {/* Labs live only until the reservation window ends: no retention setting (the policy keeps the server's value). */}
                    <LabPolicyNumberField id="lab-active-limit" title={t("manage.labs.policy.activeLimit")} value={config.data.LabPolicy.MaxActiveLabsPerTeam}
                        min={1} max={1000} nullable placeholder={t("manage.labs.policy.unlimited")} disabled={!canManage}
                        onCommit={limit => savePolicy({MaxActiveLabsPerTeam: limit})} />
                </>}
            </div>
        </FormCard>}
        <ScoringChangeConfirm open={confirming !== null} onCancel={() => setConfirming(null)} onConfirm={confirmChange} />
    </div>;
}
