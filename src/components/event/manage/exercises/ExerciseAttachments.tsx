"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useState, useSyncExternalStore} from "react";
import {useQuery} from "@tanstack/react-query";
import {ChevronRight, TriangleAlert} from "lucide-react";
import Link from "next/link";
import {toast} from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {isNotEnoughReserved} from "../resources/resourcesModel";
import {
    detachEventExercise, forkEventExercise, revertEventExercise, updateEventExercise,
    type EventExerciseAttachment,
} from "@/api/manageChallenges";
import {ApiErrorCode} from "@/api/apiErrors";
import {getManageConfig, getManageLifecycle, getManageScoring, ManageApiError} from "@/api/manage";
import {getManageLabs} from "@/api/manageLabs";
import {getImageAvailability} from "@/api/manageRegistries";
import {ImageUnavailableNotice} from "./ImageUnavailableNotice";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {useManager} from "@/components/event/manage/ManagerShell";
import {
    attachmentActionError, attachmentKind, attachmentScopeLabel, attachmentScopeTip, attachmentVersionLabel, detachWithConfirm, exercisesAppURL,
    infrastructureMismatch, isDetached, runningStandTeams, type StandTeam,
} from "./attachmentModel";
import {TipTag} from "./InfrastructureIcon";
import {SetActions} from "./SetActions";
import {SetStageField} from "./SetStageField";
import {getManageStages} from "@/api/manageStages";
import {TaskRow} from "./TaskRow";
import {setOpenByDefault, setStatus, setSummary, standReadiness} from "./taskRowModel";
import {ShowingDialog} from "./ShowingDialog";
import {blockerOf, SHOWING, showingOf, showingText} from "./showingModel";
import {SetStatusIcon} from "./SetStatusIcon";
import {NoAgentFitsTag, ResourceHeavyTag, ResourcesLine} from "./ResourceMarks";
import {ResourcePlanSummary} from "./ResourcePlanSummary";
import {TaskStatsSummary} from "./TaskStatsSummary";
import {AverageDifficulty, SubtaskCount} from "./CatalogStats";
import {InfrastructurePopover, ScoringPopover} from "./SetCardPopovers";
import {BulkSelectionBar} from "./BulkSelectionBar";
import {HintsSwitch} from "./HintsSwitch";
import {useSetOpenState} from "./useSetOpenState";
import {useBoardSets} from "./useBoardSets";
import {useBoardMutations} from "./useBoardMutations";
import {exercisesOrigin} from "@/utils/origins";
import {t, tPlural} from "@/i18n/t";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventTooltip} from "@/components/ui/EventTooltip";

type Action =
    {kind: "update" | "fork" | "revert" | "detach"; attachment: EventExerciseAttachment; attempts?: boolean; error?: string; extension?: boolean;
        // Set by 409 1813: the teams whose running stands the change recreates; confirming sends RecreateStands=true.
        stands?: StandTeam[]};

const noSubscribe = () => () => {};

// The manage URL the exercises app returns to after editing.
export function useReturnURL(): string {
    return useSyncExternalStore(noSubscribe, () => window.location.href, () => "");
}

function actionCopy(action: Action): {title: string; description: string; confirm: string; busy: string; danger?: boolean} {
    const {attachment} = action;
    if (action.stands) return {title: t("manage.exercises.action.stands.title"), description: t("manage.exercises.action.stands.description"), confirm: t("manage.exercises.action.stands.confirm"), busy: t("common.busy.recreating"), danger: true};
    if (action.kind === "update") return {title: t("manage.exercises.action.update.title", {number: attachment.LatestVersionNumber}), description: t("manage.exercises.action.update.description"), confirm: t("manage.exercises.action.update.confirm"), busy: t("common.busy.updating")};
    if (action.kind === "fork") return {title: t("manage.exercises.action.fork.title"), description: t("manage.exercises.action.fork.description"), confirm: t("manage.exercises.action.fork.confirm"), busy: t("common.busy.copying")};
    if (action.kind === "revert") return {title: t("manage.exercises.action.revert.title"), description: t("manage.exercises.action.revert.description", {number: attachment.Fork?.SourceVersionNumber ?? ""}), confirm: t("manage.exercises.action.revert.confirm"), busy: t("common.busy.returning")};
    if (action.attempts) return {title: t("manage.exercises.action.detachAttempts.title"), description: t("manage.exercises.action.detachAttempts.description"), confirm: t("manage.exercises.action.detachAttempts.confirm"), busy: t("common.busy.removing"), danger: true};
    return {title: t("manage.exercises.action.detach.title"), description: t("manage.exercises.action.detach.description"), confirm: t("manage.exercises.action.detach.confirm"), busy: t("common.busy.removing"), danger: true};
}

// “Task”: the event's sets, each collapsible, with its tasks as thin rows.
// What the flag pool means for the teams: already repeating, or how many flags against how many teams.
export function flagRepeatText(repeat: EventExerciseAttachment["FlagsRepeat"], name: string): string | null {
    if (!repeat) return null;
    // One flag for everyone is its own fact, whatever the team count.
    if (repeat.Flags === 1) return t("manage.exercises.flagRepeat.single", {name});
    return t(`manage.exercises.flagRepeat.${repeat.Reason}`, {
        name, flags: repeat.Flags, teams: repeat.Teams,
        flagsText: tPlural("manage.exercises.flagRepeat.flags", repeat.Flags), teamsText: tPlural("manage.exercises.flagRepeat.upToTeams", repeat.Teams),
    });
}

// The count comes from the board (it follows the toggle at once); before the start nothing is on the participants' board yet.
export function ExerciseAttachments() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const returnURL = useReturnURL();
    const board = useBoardSets(eventID);
    const mutations = useBoardMutations(eventID);
    const [busy, setBusy] = useState(false);
    // The module whose "show" dialog is open.
    const [showingSet, setShowingOfSet] = useState<EventExerciseAttachment | null>(null);
    const [savingShowing, setSavingShowing] = useState(false);
    const [action, setAction] = useState<Action | null>(null);
    const openState = useSetOpenState(eventID);
    const scoringQuery = useQuery({queryKey: ["event-management-scoring", eventID], queryFn: () => getManageScoring(eventID), refetchOnWindowFocus: false});
    const lifecycleQuery = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false});
    const configQuery = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const sets = board.sets.data ?? [];
    const infrastructure = sets.some(set => set.attachment.Infrastructure);
    // Stand readiness is optional: a failure only hides the stand badges.
    const labsQuery = useQuery({queryKey: ["event-management-labs", eventID], queryFn: () => getManageLabs(eventID), enabled: infrastructure, refetchInterval: 30_000, refetchOnWindowFocus: false, retry: false});
    // Which images cannot start is optional context: a failed read only hides the warnings.
    const availabilityQuery = useQuery({queryKey: ["event-image-availability", eventID], queryFn: () => getImageAvailability(eventID), enabled: infrastructure, refetchOnWindowFocus: false, retry: false, staleTime: 60_000});
    const detached = (board.attachments.data ?? []).filter(isDetached);
    // The stages are optional context for the per-set selector: a failed read only hides it.
    const stagesQuery = useQuery({queryKey: ["event-management-stages", eventID], queryFn: () => getManageStages(eventID), refetchOnWindowFocus: false, retry: false});
    const stages = stagesQuery.data ?? [];
    // Bulk selection (managers only): the selected sets that still exist.
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const selected = sets.map(set => set.attachment.ID).filter(id => picked.has(id));
    const togglePicked = (id: string) => setPicked(current => {const next = new Set(current); if (!next.delete(id)) next.add(id); return next;});

    async function runAction() {
        if (!action || busy) return;
        setBusy(true);
        try {
            const recreateStands = !!action.stands;
            if (action.kind === "update") await updateEventExercise(eventID, action.attachment.ID, undefined, recreateStands);
            if (action.kind === "fork") await forkEventExercise(eventID, action.attachment.ID, recreateStands);
            if (action.kind === "revert") await revertEventExercise(eventID, action.attachment.ID, recreateStands);
            if (action.kind === "detach") {
                const result = await detachWithConfirm(confirm => detachEventExercise(eventID, action.attachment.ID, confirm), !!action.attempts);
                if (result === "needs-confirm") {setAction({...action, attempts: true}); return;}
            }
            if (action.kind === "detach") await board.dropSets([action.attachment.ID]);
            else await board.refreshAll();
            setAction(null);
            toast.success(t(`manage.exercises.action.${action.kind}.done`));
        } catch (error) {
            const fallback = t(`manage.exercises.action.${action.kind}.failed`);
            // A running stage: nothing was changed; the dialog turns into the stand confirmation and retries with RecreateStands.
            const standTeams = runningStandTeams(error);
            if (standTeams && !action.stands) {setAction({...action, stands: standTeams}); return;}
            // Attempts conflicts stay in the dialog: the organizer has to read why.
            // 72508: the reservation cannot hold the change for all teams; the dialog offers a change request.
            if (isNotEnoughReserved(error)) setAction({...action, error: attachmentActionError(error, fallback), extension: true});
            else if (error instanceof ManageApiError && error.code === ApiErrorCode.ExerciseTaskHasAttempts) setAction({...action, error: attachmentActionError(error, fallback)});
            else {setAction(null); toastFailure(error, attachmentActionError(error, fallback));}
        } finally {setBusy(false);}
    }

    if (board.pending || scoringQuery.isPending || lifecycleQuery.isPending || configQuery.isPending) return <EventLoading event={event} />;
    if (board.failed || scoringQuery.isError || lifecycleQuery.isError || configQuery.isError) return <EventLoadError message={t("manage.exercises.loadFailed")} error={board.error ?? scoringQuery.error ?? lifecycleQuery.error ?? configQuery.error} onRetry={() => {board.retry(); void scoringQuery.refetch(); void lifecycleQuery.refetch(); void configQuery.refetch();}} />;

    const copy = action && actionCopy(action);
    // Infrastructure can be enabled only before publication.
    const published = lifecycleQuery.data.Status !== "not_published";
    return <>
        <TaskStatsSummary sets={sets} stages={stages} categories={configQuery.data.BoardView === "tiles"} />
        {scoringQuery.data.ForceEventScoring && <p className="event-manage-notice">{t("manage.challenges.task.scoringForcedNotice")}</p>}
        <ResourcePlanSummary eventID={eventID} attachments={sets.map(set => set.attachment)} />
        <HintsSwitch eventID={eventID} running={lifecycleQuery.data.Status === "started"} canManage={canManage} onSwitched={board.refreshSets} />
        <section className="event-manage-section event-sets" aria-label={t("manage.exercises.sets")}>
            {canManage && sets.length > 0 && <div className="event-bulk-select">
                <label className="event-bulk-select__all"><input type="checkbox" checked={selected.length > 0 && selected.length === sets.length}
                    ref={input => {if (input) input.indeterminate = selected.length > 0 && selected.length < sets.length;}}
                    onChange={() => setPicked(selected.length === sets.length ? new Set() : new Set(sets.map(set => set.attachment.ID)))} />{t("manage.exercises.bulk.selectAll")}</label>
                {selected.length > 0 && <BulkSelectionBar eventID={eventID} sets={sets} selected={selected} scoringForced={scoringQuery.data.ForceEventScoring} lifecycle={lifecycleQuery.data}
                    onClear={() => setPicked(new Set())} onRemoved={ids => setPicked(current => new Set([...current].filter(id => !ids.includes(id))))} />}
            </div>}
            {sets.length === 0 && detached.length === 0 && <EmptyState picture="cards" message={t(canManage ? "manage.exercises.emptyEditable" : "manage.exercises.empty")} />}
            {sets.map(({attachment, challenges}) => {
                const blocker = blockerOf(attachment, sets.map(set => set.attachment));
                const kind = attachmentKind(attachment);
                const editURL = kind === "catalog" ? null : exercisesAppURL(exercisesOrigin, "detail", {exerciseID: attachment.ExerciseID, eventID, returnURL});
                const fallback = setOpenByDefault(sets.length);
                const open = openState.isOpen(attachment.ID, fallback);
                const toggle = () => openState.toggle(attachment.ID, fallback);
                const name = attachment.ExerciseName || t("manage.exercises.set");
                const flagRepeat = flagRepeatText(attachment.FlagsRepeat, name);
                const stands = challenges.map(challenge => attachment.Infrastructure ? standReadiness(challenge.ID, labsQuery.data) : null);
                const summary = setSummary(challenges, stands);
                const mismatch = infrastructureMismatch(attachment, configQuery.data.InfrastructureAllowed);
                const unscheduled = attachment.OpenMode === SHOWING.notChosen;
                const status = setStatus(challenges, mismatch, unscheduled);
                return <article className={`event-exercise-set${open ? " is-open" : ""}${unscheduled ? " is-unscheduled" : ""}`} key={attachment.ID} aria-labelledby={`set-${attachment.ID}`}>
                    {/* The header row toggles the set; its buttons and links keep their own action. */}
                    <header className="event-exercise-set__head" onClick={clickEvent => { if (!(clickEvent.target as HTMLElement).closest("button, a, input, [role=alert]")) toggle(); }}>
                        <div className="event-exercise-set__title">
                            {canManage && <input type="checkbox" className="event-exercise-set__pick" checked={picked.has(attachment.ID)} aria-label={t("manage.exercises.bulk.select", {name})}
                                onClick={clickEvent => clickEvent.stopPropagation()} onChange={() => togglePicked(attachment.ID)} />}
                            {/* Tree-style disclosure: right when collapsed, down when open. */}
                            <EventTooltip content={t(open ? "manage.challenges.set.collapse" : "manage.challenges.set.expand", {name})} silent>{() => <button type="button" className="ib-icon-btn ib-icon-btn--sm event-exercise-set__toggle" aria-expanded={open} aria-controls={`set-tasks-${attachment.ID}`}
                                aria-label={t(open ? "manage.challenges.set.collapse" : "manage.challenges.set.expand", {name})} onClick={toggle}>
                                <ChevronRight className="event-exercise-set__chevron" size={18} aria-hidden="true" />
                            </button>}</EventTooltip>
                            <h3 id={`set-${attachment.ID}`}>{name}</h3>
                            <SetStatusIcon status={status} />
                            <span className="event-exercise-set__tags">
                                <TipTag label={attachmentVersionLabel(attachment)} tip={t("manage.challenges.set.versionTip", {number: attachment.VersionNumber})} />
                                <TipTag label={attachmentScopeLabel(kind)} tip={attachmentScopeTip(kind)} />
                            </span>
                            {attachment.Infrastructure && <InfrastructurePopover resources={attachment.Resources} stand={summary.stand} />}
                            <ResourceHeavyTag show={attachment.ResourceHeavy} />
                            <NoAgentFitsTag show={attachment.NoAgentFits} />
                            {flagRepeat && !open && <EventTooltip content={flagRepeat}>{id => <span className="event-exercise-set__warn-mark" role="img" tabIndex={0} aria-label={flagRepeat} aria-describedby={id}><TriangleAlert size={16} aria-hidden="true" /></span>}</EventTooltip>}
                            {(availabilityQuery.data?.get(attachment.ID)?.length ?? 0) > 0 && <span className="ib-tag ib-tag--sm ib-tag--danger" data-image-unavailable>{t("manage.registries.unavailable")}</span>}
                        </div>
                        <div className="event-exercise-set__side">
                            {/* Only the difficulty, the subtask count (it opens the names) and the scoring (it opens the details);
                                the lab's resources sit behind the infrastructure mark on the left. Popovers never toggle the set. */}
                            <span className="event-exercise-set__stats">
                                <AverageDifficulty average={attachment.AvgDifficulty} />
                                <SubtaskCount count={attachment.TaskCount} names={attachment.TaskNames} labelled />
                                <ScoringPopover tasks={challenges} scoring={scoringQuery.data} />
                            </span>
                            {canManage && <SetActions attachment={attachment} kind={kind} name={name} editURL={editURL} busy={busy} broken={mismatch}
                                onAction={kind => setAction(kind === "detach" ? {kind, attachment, attempts: attachment.HasAttempts} : {kind, attachment})} />}
                        </div>
                        <ImageUnavailableNotice items={availabilityQuery.data?.get(attachment.ID) ?? []} canManage={canManage} />
                        {attachment.AccessLost && <div className="event-exercise-set__warning event-exercise-set__warning--warn" role="note">
                            <TriangleAlert size={16} aria-hidden="true" /><span>{attachment.AttachedByName
                                ? t("manage.exercises.accessLost", {name: attachment.AttachedByName}) : t("manage.exercises.accessLostUnknown")}</span>
                        </div>}
                        {unscheduled && <div className="event-exercise-set__warning event-exercise-set__warning--warn" role="note">
                            <TriangleAlert size={16} aria-hidden="true" /><span>{t("manage.showing.never")}</span>
                            {canManage && <button type="button" className="ib-btn ib-btn--sm" onClick={() => setShowingOfSet(attachment)}>{t("manage.showing.choose")}</button>}
                        </div>}
                        {blocker && <div className="event-exercise-set__warning event-exercise-set__warning--warn" role="note">
                            <TriangleAlert size={16} aria-hidden="true" /><span>{t("manage.showing.blocked", {name: blocker})}</span>
                        </div>}
                        {mismatch && <div className="event-exercise-set__warning" role="alert">
                            <span><strong>{t("manage.challenges.set.infraMissing")}</strong> {t(published ? "manage.challenges.set.infraMissingAfter" : "manage.challenges.set.infraMissingBefore")}</span>
                        </div>}
                    </header>
                    {open && <div className="event-exercise-set__body" id={`set-tasks-${attachment.ID}`}>
                        {/* The details the one-line header leaves out. */}
                        <div className="event-exercise-set__details">
                            {/* Phones keep the name whole in the one-line header: the version and the source move here. */}
                            <span className="event-exercise-set__tags event-exercise-set__tags--details">{attachmentVersionLabel(attachment)} · {attachmentScopeLabel(kind)}</span>
                            <p className="event-exercise-set__meta">
                                {[
                                    tPlural("manage.exercises.meta.challenges", attachment.ChallengeCount),
                                    attachment.VariantMode === 1 && attachment.FixedVariantIndex !== null ? t("manage.exercises.meta.fixedVariant", {number: attachment.FixedVariantIndex + 1})
                                        : attachment.VariantCount > 1 ? tPlural("manage.exercises.meta.variants", attachment.VariantCount) : "",
                                    attachment.Fork ? t("manage.exercises.meta.forkOf", {number: attachment.Fork.SourceVersionNumber}) : "",
                                ].filter(Boolean).join(" · ")}
                            </p>
                            <ResourcesLine resources={attachment.Resources} className="event-exercise-set__meta" />
                            {/* A warning, not an error: its full text once, here in the open set; a collapsed set keeps only the mark. */}
                            {flagRepeat && <div className="event-exercise-set__warning event-exercise-set__warning--warn" role="note">
                                <TriangleAlert size={16} aria-hidden="true" /><span>{flagRepeat}</span>
                            </div>}
                        </div>
                        {/* One setting says when the module shows and until when. */}
                        <div className="event-exercise-set__showing">
                            <span>{t("manage.showing.label")}: <strong>{showingText(showingOf(attachment), attachment.StageID !== null)}</strong></span>
                            {canManage && <button type="button" className="ib-btn ib-btn--sm" onClick={() => setShowingOfSet(attachment)}>{t("manage.showing.change")}</button>}
                        </div>
                        {stages.length > 0 && <SetStageField eventID={eventID} attachment={attachment} stages={stages} canManage={canManage} />}
                        {attachment.UpdateAvailable && <div className="event-exercise-set__notice">
                            <span><strong>{t("manage.exercises.updateAvailable", {number: attachment.LatestVersionNumber})}</strong> {t("manage.exercises.settingsKept")}</span>
                            {canManage && <button className="ib-btn ib-btn--sm ib-btn--primary" type="button" disabled={busy} onClick={() => setAction({kind: "update", attachment})}>{t("manage.exercises.action.update.confirm")}</button>}
                        </div>}
                        {attachment.Fork?.SourceUpdateAvailable && <div className="event-exercise-set__notice">
                            <span><strong>{t("manage.exercises.sourceUpdateAvailable", {number: attachment.Fork.SourceLatestVersionNumber})}</strong> {t("manage.exercises.copyNotUpdated")}</span>
                        </div>}
                        {challenges.length === 0 ? <EmptyState compact message={t("manage.exercises.setEmpty")} /> : <ul className="event-task-list">
                            {challenges.map(challenge => <TaskRow key={challenge.ID} eventID={eventID} attachment={attachment} challenge={challenge}
                                scoring={scoringQuery.data} lifecycle={lifecycleQuery.data} stand={attachment.Infrastructure ? standReadiness(challenge.ID, labsQuery.data) : null}
                                canManage={canManage} eventAttempts={configQuery.data.MaxFlagAttempts} onSaved={board.refreshSets} onHintsEnabled={(challengeID, enabled) => mutations.setHintsEnabled(attachment.ID, challengeID, enabled)}
                                onMaxAttempts={(challengeID, limit) => mutations.setMaxFlagAttempts(attachment.ID, challengeID, limit)} />)}
                        </ul>}
                    </div>}
                </article>;
            })}
            {detached.map(attachment => <article className="event-exercise-set is-detached" key={attachment.ID} aria-label={t("manage.exercises.detachedLabel", {name: attachment.ExerciseName})}>
                <header className="event-exercise-set__head">
                    <div className="event-exercise-set__title"><h3>{attachment.ExerciseName || t("manage.exercises.set")}</h3><span className="ib-tag ib-tag--sm">{t("manage.exercises.detached")}</span></div>
                    <p className="event-exercise-set__meta">{attachment.DetachedAt ? t("manage.exercises.detachedAtNote", {date: new Intl.DateTimeFormat(getLocale(), {dateStyle: "medium"}).format(new Date(attachment.DetachedAt))}) : t("manage.exercises.detachedNote")}</p>
                </header>
            </article>)}
        </section>
        {showingSet && <ShowingDialog initial={showingOf(showingSet)} subject={showingSet.ExerciseName} inPart={showingSet.StageID !== null} busy={savingShowing}
            onCancel={() => setShowingOfSet(null)} onSave={showing => {
                setSavingShowing(true);
                mutations.saveShowing([showingSet.ID], showing).then(() => setShowingOfSet(null))
                    .catch(error => toastFailure(error, t("manage.showing.failed"))).finally(() => setSavingShowing(false));
            }} />}
        <ConfirmDialog open={!!action} onCancel={() => setAction(null)} tone={copy?.danger ? "danger" : "default"} busy={busy} disabled={!!action?.error} error={action?.error}
            title={copy?.title ?? ""} description={copy?.description} subject={action?.attachment.ExerciseName}
            cancelLabel={action?.error ? t("common.close") : undefined} confirmLabel={copy?.confirm ?? ""} busyLabel={copy?.busy ?? ""} onConfirm={() => void runAction()}>
            {action?.stands && action.stands.length > 0 && <p className="event-manage-notice">{t("manage.exercises.action.stands.teams", {names: action.stands.map(team => team.Name || t("manage.exercises.action.stands.moderators")).join(", ")})}</p>}
            {action?.extension && <Link className="ib-btn" href="/manage/resources?request=1" onClick={() => setAction(null)}>{t("manage.exercises.attachDialog.requestExtension")}</Link>}
        </ConfirmDialog>
    </>;
}
