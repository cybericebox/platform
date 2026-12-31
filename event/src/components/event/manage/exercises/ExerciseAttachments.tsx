"use client";

import {useSignal} from "@/utils/signals";
import {safetyPollMs} from "@/utils/participantSignals";
import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useEffect, useState, useSyncExternalStore, type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {ArrowUpCircle, ChevronLeft, TriangleAlert} from "lucide-react";
import {PageAction} from "../PageLine";
import {Details} from "@ui/page/Details";
import {useSessionDraftState} from "../manualDraft";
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
import {getImageAvailability} from "@/api/manageImages";
import {ImageUnavailableNotice} from "./ImageUnavailableNotice";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {useManager} from "@/components/event/manage/ManagerShell";
import {attachmentActionError, attachmentKind, attachmentScopeLabel, attachmentScopeTip, detachWithConfirm, exercisesAppURL, infrastructureMismatch, isDetached, runningStandTeams, type StandTeam} from "./attachmentModel";
import {TipTag} from "./InfrastructureIcon";
import {SetActions} from "./SetActions";
import {SetStageField} from "./SetStageField";
import {getManageStages} from "@/api/manageStages";
import {TaskRow} from "./TaskRow";
import {setStatus, setSummary, standReadiness} from "./taskRowModel";
import {ShowingDialog} from "./ShowingDialog";
import {blockerOf, SHOWING, showingOf} from "./showingModel";
import {ShowingCell} from "./ShowingCell";
import {SetStatusIcon} from "./SetStatusIcon";
import {NoAgentFitsTag, ResourceHeavyTag, ResourcesLine} from "./ResourceMarks";
import {ResourcePlanSummary} from "./ResourcePlanSummary";
import {TaskStatsSummary} from "./TaskStatsSummary";
import {averageLevel, SubtaskCount} from "./CatalogStats";
import {ScoringPopover, StandSign} from "./SetCardPopovers";
import {BulkSelectionBar} from "./BulkSelectionBar";
import {ModuleTable, type ModuleRow} from "./ModuleTable";
import type {ColumnDef} from "@ui/table/useIndexList";
import type {BoardSet} from "./challengeOrder";
import {getModeratorResults} from "@/api/manageResults";
import {taskKind} from "./taskRowModel";
import {useBoardSets} from "./useBoardSets";
import {useBoardMutations} from "./useBoardMutations";
import {exercisesOrigin} from "@/utils/origins";
import {t, tPlural} from "@/i18n/t";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {namedParts, partLabel} from "@/utils/partLabel";
import {moduleDifficultyKey} from "@ui/difficulty/difficulty";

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

const points = (challenges: {Points: number}[]) => challenges.reduce((sum, challenge) => sum + challenge.Points, 0);

function difficultyWord(average: number | null): string {
    return average === null ? "—" : t(moduleDifficultyKey(averageLevel(average)));
}
const lostText = (attachment: EventExerciseAttachment) => attachment.AttachedByName ? t("manage.exercises.accessLost", {name: attachment.AttachedByName}) : t("manage.exercises.accessLostUnknown");

// One departure from normal in the row: a short word, the sentence behind it.
function RowNote({tone, text, detail}: {tone: "warn" | "bad"; text: string; detail: string}) {
    return <EventTooltip content={detail}>{id => <span className={`is-${tone}`} tabIndex={0} aria-describedby={id}>{text}</span>}</EventTooltip>;
}

// “Modules”: the event's sets as one list, a row each; one is open at a time and shows its tasks under itself.
// What the flag pool means for the teams: already repeating, or how many flags against how many teams.
export function flagRepeatText(repeat: EventExerciseAttachment["FlagsRepeat"]): string | null {
    if (!repeat) return null;
    // One flag for everyone is its own fact, whatever the team count.
    if (repeat.Flags === 1) return t("manage.exercises.flagRepeat.single");
    return t(`manage.exercises.flagRepeat.${repeat.Reason}`, {
        flags: repeat.Flags, teams: repeat.Teams,
        flagsText: tPlural("manage.exercises.flagRepeat.flags", repeat.Flags), teamsText: tPlural("manage.exercises.flagRepeat.upToTeams", repeat.Teams),
    });
}

// The count comes from the board (it follows the toggle at once); before the start nothing is on the participants' board yet.
export function ExerciseAttachments({statsOpen = false, onCloseStats}: {statsOpen?: boolean; onCloseStats?: () => void}) {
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
    // The module whose details stand beside the list.
    const [chosen, setChosen] = useSessionDraftState<string | null>("module-details", null, {dirty: () => false});
    const scoringQuery = useQuery({queryKey: ["event-management-scoring", eventID], queryFn: () => getManageScoring(eventID), refetchOnWindowFocus: false});
    const lifecycleQuery = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false});
    const configQuery = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const sets = board.sets.data ?? [];
    const infrastructure = sets.some(set => set.attachment.Infrastructure);
    // Stand readiness is optional: a failure only hides the stand badges.
    const standsSignalled = useSignal(eventID, "stands", infrastructure);
    const labsQuery = useQuery({queryKey: ["event-management-labs", eventID], queryFn: () => getManageLabs(eventID), enabled: infrastructure, refetchInterval: standsSignalled ? safetyPollMs : 30_000, refetchOnWindowFocus: false, retry: false});
    // Which images cannot start is optional context: a failed read only hides the warnings.
    const availabilityQuery = useQuery({queryKey: ["event-image-availability", eventID], queryFn: () => getImageAvailability(eventID), enabled: infrastructure, refetchOnWindowFocus: false, retry: false, staleTime: 60_000});
    const detached = (board.attachments.data ?? []).filter(isDetached);
    // The stages are optional context for the per-set selector: a failed read only hides it.
    const stagesQuery = useQuery({queryKey: ["event-management-stages", eventID], queryFn: () => getManageStages(eventID), refetchOnWindowFocus: false, retry: false});
    const stages = namedParts(stagesQuery.data ?? []);
    // Who solved is read only once the event is on.
    const started = lifecycleQuery.data?.Status === "started" || lifecycleQuery.data?.Status === "finished";
    const resultsQuery = useQuery({queryKey: ["event-management-moderator-results", eventID], queryFn: () => getModeratorResults(eventID), enabled: started, retry: false, refetchOnWindowFocus: false});
    const [picked, setPicked] = useState<string[]>([]);
    // A link that names modules (from «Now») arrives with them selected.
    useEffect(() => {
        const url = new URL(window.location.href);
        const asked = url.searchParams.get("select");
        if (asked === null) return;
        url.searchParams.delete("select");
        window.history.replaceState(window.history.state, "", url);
        // The address is read once the page stands: the choice follows it in its own turn.
        void Promise.resolve().then(() => setPicked(asked.split(",").filter(Boolean)));
    }, []);

    // A link from the task page names one module: its tasks stand open beside the list.
    useEffect(() => {
        const url = new URL(window.location.href);
        const asked = url.searchParams.get("module");
        if (!asked) return;
        url.searchParams.delete("module");
        window.history.replaceState(window.history.state, "", url);
        void Promise.resolve().then(() => setChosen(asked));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the page opens
    }, []);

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
    // What a module is like, computed for its row and for its details.
    const factsOf = (attachment: EventExerciseAttachment, challenges: BoardSet["challenges"]) => {
        const kind = attachmentKind(attachment);
        const stands = challenges.map(challenge => attachment.Infrastructure ? standReadiness(challenge.ID, labsQuery.data) : null);
        const mismatch = infrastructureMismatch(attachment, configQuery.data.InfrastructureAllowed);
        const unscheduled = attachment.OpenMode === SHOWING.notChosen;
        return {
            kind, stands, mismatch, unscheduled,
            editURL: kind === "catalog" ? null : exercisesAppURL(exercisesOrigin, "detail", {exerciseID: attachment.ExerciseID, eventID, returnURL}),
            name: attachment.ExerciseName || t("manage.exercises.set"),
            blocker: blockerOf(attachment, sets.map(set => set.attachment)),
            flagRepeat: flagRepeatText(attachment.FlagsRepeat),
            summary: setSummary(challenges, stands),
            status: setStatus(challenges, mismatch, unscheduled),
            unpublished: challenges.filter(challenge => !challenge.Published).length,
        };
    };
    const rows: ModuleRow[] = [
        ...sets.map((set, place) => ({...set, id: set.attachment.ID, name: set.attachment.ExerciseName || t("manage.exercises.set"), detached: false, place})),
        ...detached.map((attachment, index) => ({attachment, challenges: [], id: attachment.ID, name: attachment.ExerciseName || t("manage.exercises.set"), detached: true, place: sets.length + index})),
    ];
    const detailsOf = ({attachment, challenges}: ModuleRow) => {
        const {name, blocker, editURL, kind, mismatch, flagRepeat} = factsOf(attachment, challenges);
                return <Details key={attachment.ID} title={name} onClose={() => setChosen(null)}>
            <div className="event-exercise-set__body" id={`set-tasks-${attachment.ID}`}>
                {/* The facts of the module as short pairs, above its tasks. */}
                <div className="event-set-facts">
                <dl>
                    <div><dt>{t("manage.showing.label")}</dt><dd><ShowingCell showing={showingOf(attachment)} name={name} inPart={attachment.StageID !== null} canManage={canManage} onOpen={() => setShowingOfSet(attachment)} /></dd></div>
                </dl>
                {stages.length > 0 && <SetStageField eventID={eventID} attachment={attachment} stages={stages} canManage={canManage} />}
                <dl>
                    <div><dt>{t("manage.exercises.facts.difficulty")}</dt><dd>{difficultyWord(attachment.AvgDifficulty)}</dd></div>
                    <div><dt>{t("manage.exercises.row.scoring")}</dt><dd><ScoringPopover tasks={challenges} scoring={scoringQuery.data} /></dd></div>
                    <div><dt>{t("manage.exercises.facts.version")}</dt><dd title={t("manage.challenges.set.versionTip", {number: attachment.VersionNumber})}>{attachment.VersionNumber}</dd></div>
                </dl>
                </div>
                <div className="event-exercise-set__details">
                    {kind !== "catalog" && <TipTag label={attachmentScopeLabel(kind)} tip={attachmentScopeTip(kind)} />}
                    {[attachment.VariantMode === 1 && attachment.FixedVariantIndex !== null ? t("manage.exercises.meta.fixedVariant", {number: attachment.FixedVariantIndex + 1})
                        : attachment.VariantCount > 1 ? tPlural("manage.exercises.meta.variants", attachment.VariantCount) : "",
                        attachment.Fork ? t("manage.exercises.meta.forkOf", {number: attachment.Fork.SourceVersionNumber}) : ""].filter(Boolean).map(text => <span key={text}>{text}</span>)}
                    <ResourcesLine resources={attachment.Resources} className="event-exercise-set__meta" />
                </div>
                {/* Each said once, beside what it is about. */}
                {mismatch && <p className="event-exercise-set__note is-bad" role="alert"><strong>{t("manage.challenges.set.infraMissing")}</strong> {t(published ? "manage.challenges.set.infraMissingAfter" : "manage.challenges.set.infraMissingBefore")}</p>}
                {blocker && <p className="event-exercise-set__note" role="note">{t("manage.showing.blocked", {name: blocker})}</p>}
                {attachment.AccessLost && <p className="event-exercise-set__note" role="note">{lostText(attachment)}</p>}
                <ImageUnavailableNotice items={availabilityQuery.data?.get(attachment.ID) ?? []} editURL={canManage ? editURL : null} />
                {flagRepeat && <div className="event-exercise-set__warning event-exercise-set__warning--warn" role="note">
                    <TriangleAlert size={16} aria-hidden="true" /><span>{flagRepeat}</span>
                </div>}
                {attachment.UpdateAvailable && <div className="event-exercise-set__notice">
                    <span><strong>{t("manage.exercises.updateAvailable", {number: attachment.LatestVersionNumber})}</strong> {t("manage.exercises.settingsKept")}</span>
                    {canManage && <button className="ib-btn ib-btn--sm ib-btn--primary" type="button" disabled={busy} onClick={() => setAction({kind: "update", attachment})}>{t("manage.exercises.action.update.confirm")}</button>}
                </div>}
                {attachment.Fork?.SourceUpdateAvailable && <div className="event-exercise-set__notice">
                    <span><strong>{t("manage.exercises.sourceUpdateAvailable", {number: attachment.Fork.SourceLatestVersionNumber})}</strong> {t("manage.exercises.copyNotUpdated")}</span>
                </div>}
                {challenges.length === 0 ? <EmptyState kind="task" compact message={t("manage.exercises.setEmpty")} /> : <ul className="event-task-list">
                    {challenges.map(challenge => <TaskRow key={challenge.ID} eventID={eventID} attachment={attachment} challenge={challenge}
                        scoring={scoringQuery.data} lifecycle={lifecycleQuery.data} stand={attachment.Infrastructure ? standReadiness(challenge.ID, labsQuery.data) : null}
                        canManage={canManage} eventAttempts={configQuery.data.MaxFlagAttempts} onSaved={board.refreshSets} onHintsEnabled={(challengeID, enabled) => mutations.setHintsEnabled(attachment.ID, challengeID, enabled)}
                        onMaxAttempts={(challengeID, limit) => mutations.setMaxFlagAttempts(attachment.ID, challengeID, limit)} />)}
                </ul>}
            </div>
        </Details>;
    };
    // Teams that solved every task of a module that takes answers; null: not known (the results are closed to the person).
    const solvedBy = (challenges: BoardSet["challenges"]) => {
        const asked = challenges.filter(challenge => taskKind(challenge) !== "theory").map(challenge => challenge.ID);
        if (!resultsQuery.data || !asked.length) return null;
        return resultsQuery.data.Teams.filter(team => !team.Moderators && asked.every(id => team.Solves.some(solve => solve.ChallengeID === id))).length;
    };
    const difficultyText = (row: ModuleRow) => row.detached ? "—" : difficultyWord(row.attachment.AvgDifficulty);
    const partText = (row: ModuleRow) => {
        const stage = stages.find(item => item.ID === row.attachment.StageID);
        return row.detached ? "—" : stage ? partLabel(stage, stages) : t("manage.stages.set.whole");
    };
    // The time a module's showing has to stay within: its part's, else the event's.
    const windowOf = (stageID: string | null) => {
        const stage = stages.find(item => item.ID === stageID);
        return stage ? {start: stage.OpensAt, end: stage.ClosesAt} : {start: lifecycleQuery.data.StartAt, end: lifecycleQuery.data.FinishAt};
    };
    const columns: ColumnDef<ModuleRow>[] = [
        {key: "module", label: t("manage.exercises.col.module"), sort: "module", width: 250, text: row => row.name, cell: row => {
            if (row.detached) return <span className="event-module is-detached"><strong className="event-module__name">{row.name}</strong>
                <EventTooltip content={row.attachment.DetachedAt ? t("manage.exercises.detachedAtNote", {date: new Intl.DateTimeFormat(getLocale(), {dateStyle: "medium"}).format(new Date(row.attachment.DetachedAt))}) : t("manage.exercises.detachedNote")}>{id => <span className="ib-tag ib-tag--sm" tabIndex={0} aria-describedby={id}>{t("manage.exercises.detached")}</span>}</EventTooltip></span>;
            const {attachment} = row;
            const {name, blocker, mismatch, status, unpublished, flagRepeat} = factsOf(attachment, row.challenges);
            const open = chosen === attachment.ID;
            return <span className="event-module">
                <button type="button" className="event-module__name" aria-expanded={open} onClick={() => setChosen(open ? null : attachment.ID)}>{name}</button>
                {attachment.UpdateAvailable && <EventTooltip content={t("manage.exercises.row.update")}>{id => <span className="event-exercise-set__update" role="img" tabIndex={0} aria-label={t("manage.exercises.row.update")} aria-describedby={id}><ArrowUpCircle size={16} aria-hidden="true" /></span>}</EventTooltip>}
                <ResourceHeavyTag show={attachment.ResourceHeavy} />
                <NoAgentFitsTag show={attachment.NoAgentFits} />
                {flagRepeat && <EventTooltip content={flagRepeat}>{id => <span className="event-exercise-set__warn-mark" role="img" tabIndex={0} aria-label={flagRepeat} aria-describedby={id}><TriangleAlert size={16} aria-hidden="true" /></span>}</EventTooltip>}
                {/* Only what is not the normal case is said here, shortly; the whole text is in the tooltip and in the details. */}
                <span className="event-module__notes">
                    {status !== "shown" && !mismatch && <SetStatusIcon status={status} />}
                    {mismatch && <RowNote tone="bad" text={t("manage.exercises.row.noStands")} detail={`${t("manage.challenges.set.infraMissing")} ${t(published ? "manage.challenges.set.infraMissingAfter" : "manage.challenges.set.infraMissingBefore")}`} />}
                    {blocker && <RowNote tone="warn" text={t("manage.exercises.row.blocked")} detail={t("manage.showing.blocked", {name: blocker})} />}
                    {attachment.AccessLost && <RowNote tone="warn" text={t("manage.exercises.row.accessLost")} detail={lostText(attachment)} />}
                    {unpublished > 0 && <span className="is-warn">{t("manage.exercises.row.unpublished", {count: unpublished})}</span>}
                    {(availabilityQuery.data?.get(attachment.ID)?.length ?? 0) > 0 && <span className="is-bad" data-image-unavailable>{t("manage.images.unavailable")}</span>}
                </span>
            </span>;
        }},
        {key: "difficulty", label: t("manage.exercises.facts.difficulty"), sort: "difficulty", width: 130, floor: 130, cell: difficultyText, text: difficultyText},
        {key: "tasks", label: t("manage.exercises.col.tasks"), sort: "tasks", width: 112, floor: 112, text: row => String(row.attachment.TaskCount ?? ""), cell: row => row.detached ? "—" : <SubtaskCount count={row.attachment.TaskCount} names={row.attachment.TaskNames} />},
        {key: "points", label: t("manage.exercises.col.points"), sort: "points", width: 80, firstDesc: true, text: row => String(points(row.challenges)), cell: row => row.detached ? "—" : points(row.challenges), short: row => row.detached ? null : `${points(row.challenges)} ${tPlural("manage.exercises.row.pointsUnit", points(row.challenges))}`},
        ...(stages.length > 1 ? [{key: "part", label: t("manage.stages.set.label"), sort: "part", width: 120, cell: partText, text: partText}] : []),
        {key: "stand", label: t("manage.exercises.col.stand"), sort: "stand", width: 80, cell: row => !row.detached && row.attachment.Infrastructure
            ? <StandSign ready={factsOf(row.attachment, row.challenges).summary.stand} /> : null},
        ...(started ? [{key: "solved", label: t("manage.exercises.col.solved"), sort: "solved", width: 140, firstDesc: true, cell: (row: ModuleRow) => {
                const count = row.detached ? null : solvedBy(row.challenges);
                return count === null ? "—" : <EventTooltip content={t("manage.exercises.col.solvedHelp")}>{id => <span tabIndex={0} aria-describedby={id}>{count}</span>}</EventTooltip>;
            }, short: (row: ModuleRow) => row.detached || solvedBy(row.challenges) === null ? null : `${t("manage.exercises.col.solved")}: ${solvedBy(row.challenges)}`}] : []),
        {key: "showing", label: t("manage.showing.label"), width: 200, phone: "end", cell: row => row.detached ? "—"
            : <ShowingCell showing={showingOf(row.attachment)} name={row.name} inPart={row.attachment.StageID !== null} canManage={canManage} onOpen={() => setShowingOfSet(row.attachment)} />},
    ];
    const open = rows.find(row => !row.detached && row.id === chosen);
    // The figures of the modules take the side of the open one.
    const details: ReactNode = statsOpen && sets.length > 0 ? <Details title={t("manage.exercises.stats.toggle")} onClose={() => onCloseStats?.()}>
        <TaskStatsSummary sets={sets} stages={stages} categories={(configQuery.data.BoardView ?? "list") !== "list"} />
    </Details> : open ? detailsOf(open) : null;
    const back = () => {setChosen(null); onCloseStats?.();};
    return <>
        {/* On a phone the details stand instead of the list, so the bar leads back to it. */}
        {details && <PageAction><button type="button" className="ib-btn event-sets__back" onClick={back}><ChevronLeft size={16} aria-hidden="true" />{t("manage.nav.modules")}</button></PageAction>}
        {(scoringQuery.data.ForceEventScoring || sets.length > 0) && <div className="event-sets__strip">
            {scoringQuery.data.ForceEventScoring && <p className="event-manage-notice">{t("manage.challenges.task.scoringForcedNotice")}</p>}
            <ResourcePlanSummary eventID={eventID} attachments={sets.map(set => set.attachment)} />
        </div>}
        <ModuleTable eventID={eventID} hidden={sets.some(set => set.attachment.StageID !== null) ? [] : ["part"]} rows={rows} columns={columns} details={details} current={chosen} pick={picked}
            sort={{module: row => row.name, difficulty: row => row.attachment.AvgDifficulty ?? 0, tasks: row => row.attachment.TaskCount ?? 0, points: row => points(row.challenges), part: partText,
                stand: row => row.attachment.Infrastructure ? 1 : 0, solved: row => solvedBy(row.challenges) ?? -1}}
            emptyMessage={t(canManage ? "manage.exercises.emptyEditable" : "manage.exercises.empty")}
            onRowClick={row => {if (!row.detached) setChosen(chosen === row.id ? null : row.id);}}
            rowActions={canManage ? row => {
                if (row.detached) return null;
                const {kind, name, editURL, mismatch} = factsOf(row.attachment, row.challenges);
                return <SetActions attachment={row.attachment} kind={kind} name={name} editURL={editURL} busy={busy} broken={mismatch}
                    onAction={kind => setAction(kind === "detach" ? {kind, attachment: row.attachment, attempts: row.attachment.HasAttempts} : {kind, attachment: row.attachment})} />;
            } : undefined}
            bulk={canManage ? (selected, drop) => <BulkSelectionBar eventID={eventID} sets={sets} selected={selected} scoringForced={scoringQuery.data.ForceEventScoring} lifecycle={lifecycleQuery.data} onRemoved={drop} /> : undefined} />
        {showingSet && <ShowingDialog initial={showingOf(showingSet)} subject={showingSet.ExerciseName} inPart={showingSet.StageID !== null} window={windowOf(showingSet.StageID)} busy={savingShowing}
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
