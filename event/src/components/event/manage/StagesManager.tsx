"use client";

import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useState, type FormEvent} from "react";
import {Plus} from "lucide-react";
import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {apiErrorMessage, apiErrorText, ApiErrorCode} from "@/api/apiErrors";
import {ManageApiError, type ManageLifecycle} from "@/api/manage";
import {
    createManageStage, deleteManageStage, getManageStages, updateManageStage, type ManageStage, type StageUpdateInput,
} from "@/api/manageStages";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {ManageDateField} from "@/components/event/manage/ManageDateField";
import {useHasKey} from "@/components/event/manage/managerContext";
import {StageExtend} from "@/components/event/manage/StageExtend";
import {countdownValid, StageStartField, START_BY_BUTTON, START_BY_SCHEDULE} from "@/components/event/manage/StageStartField";
import {StageTeamsLine} from "@/components/event/manage/StageTeams";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {PartNamesSetting} from "@/components/event/manage/PartNamesSetting";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventButton} from "@/components/ui/EventButton";
import {t} from "@/i18n/t";
import {formatDateTime} from "@/utils/dateTime";
import {draftOfStage, isoOf, localDateTime, shortBreaks, stageDirty, stageLocks, type StageDraft} from "./stagesModel";
import "./stagesManage.css";

const stagesKey = (eventID: string) => ["event-management-stages", eventID];

// The server's reason for a refused stage change, else the caller's text.
const failureText = (failure: unknown, fallback: string) => failure instanceof ManageApiError ? apiErrorText(failure, fallback) : fallback;

type StageFieldErrors = {name?: string; opens?: string; closes?: string};
function stageFailureFields(failure: unknown): StageFieldErrors | null {
    if (!(failure instanceof ManageApiError)) return null;
    if (failure.code === ApiErrorCode.StageNameExists || failure.code === ApiErrorCode.NameInvalidCharacters) return {name: apiErrorMessage(failure.code)};
    if (failure.code === ApiErrorCode.StageOverlap) return {opens: apiErrorMessage(failure.code), closes: apiErrorMessage(failure.code)};
    return null;
}

const stateTag = (state: ManageStage["State"]) => <span className={`ib-tag ib-tag--sm${state === "open" ? " ib-tag--ok" : ""}`}>{t(`manage.stages.state.${state}`)}</span>;

function StageBoundaryField({id, title, help, value, bound, eventDate, disabled, opening, onChange, onBoundChange, error}: {
    id: string; title: string; help: string; value: string; bound: boolean; eventDate: string | null;
    disabled: boolean; opening: boolean; error?: string; onChange: (value: string) => void; onBoundChange: (bound: boolean) => void;
}) {
    const t = useT()
    const missingFinish = !opening && !eventDate && !disabled;
    return <div className="event-stage__boundary">
        <ManageDateField id={id} title={title} help={help} value={value} onChange={onChange} disabled={disabled || bound} required error={error} />
        <div className="event-stage__date-source" role="radiogroup" aria-label={t(opening ? "manage.stages.opensSource" : "manage.stages.closesSource")} aria-describedby={missingFinish ? `${id}-unavailable` : undefined}>
            <label><input type="radio" name={`${id}-source`} checked={!bound} disabled={disabled} onChange={() => onBoundChange(false)} /><span>{t("manage.stages.source.custom")}</span></label>
            <label><input type="radio" name={`${id}-source`} checked={bound} disabled={disabled || !eventDate} onChange={() => onBoundChange(true)} /><span>{t(opening ? "manage.stages.source.eventStart" : "manage.stages.source.eventFinish")}</span></label>
        </div>
        {missingFinish && <p className="event-stage__lead" id={`${id}-unavailable`}>{t("manage.stages.boundFinishUnavailable")}</p>}
    </div>;
}

function StageRow({eventID, stage, stages, lifecycle, canManage}: {
    eventID: string; stage: ManageStage; stages: ManageStage[]; lifecycle: ManageLifecycle; canManage: boolean;
}) {
    const t = useT()
    const queryClient = useQueryClient();
    const has = useHasKey();
    const locks = stageLocks(stage);
    const [edit, setEdit] = useSessionDraftState<{stageID: string; value: StageDraft} | null>(`stage-${stage.ID}`, null);
    // Drafts saved before source selection existed inherit the server's migrated source choices.
    const draft = edit?.stageID === stage.ID ? {...draftOfStage(stage), ...edit.value} : draftOfStage(stage);
    const dirty = stageDirty(stage, draft);
    // The dates are only a plan until the button is pressed; a part that has started or been pressed has no start to choose.
    const started = stage.State !== "upcoming" || !!stage.StartedAt;
    const planned = draft.StartMode === START_BY_BUTTON && !started;
    const countdownOk = started || draft.StartMode !== START_BY_BUTTON || countdownValid(draft.CountdownSeconds);
    useDraftDirty(`stage-${stage.ID}`, dirty);
    const [saving, setSaving] = useState(false);
    const [dialog, setDialog] = useState<"close" | "delete" | null>(null);
    const [busy, setBusy] = useState(false);
    const [dialogError, setDialogError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<StageFieldErrors>({});

    const apply = (saved: ManageStage) => queryClient.setQueryData<ManageStage[]>(stagesKey(eventID), current => (current ?? []).map(item => item.ID === saved.ID ? saved : item).sort((a, b) => Date.parse(a.OpensAt) - Date.parse(b.OpensAt)));
    const refresh = () => queryClient.invalidateQueries({queryKey: stagesKey(eventID), exact: true});

    async function save(submitEvent: FormEvent) {
        submitEvent.preventDefault();
        if (!canManage || !dirty || saving || !countdownOk) return;
        const input: StageUpdateInput = {Name: draft.Name.trim()};
        if (!locks.opens) {
            if (draft.StartMode !== stage.StartMode) input.StartMode = draft.StartMode;
            if (draft.StartMode === START_BY_BUTTON && (draft.StartMode !== stage.StartMode || draft.CountdownSeconds !== stage.CountdownSeconds)) input.CountdownSeconds = draft.CountdownSeconds;
            input.OpensWithEvent = !!draft.OpensWithEvent;
            if (!draft.OpensWithEvent) input.OpensAt = draft.OpensAt === localDateTime(stage.OpensAt) ? stage.OpensAt : isoOf(draft.OpensAt) ?? undefined;
        }
        if (!locks.closes) {
            input.ClosesWithEvent = !!draft.ClosesWithEvent;
            if (!draft.ClosesWithEvent) input.ClosesAt = draft.ClosesAt === localDateTime(stage.ClosesAt) ? stage.ClosesAt : isoOf(draft.ClosesAt) ?? undefined;
        }
        setSaving(true);
        setFieldErrors({});
        try {
            apply(await updateManageStage(eventID, stage.ID, input));
            setEdit(current => current === edit ? null : current);
            toast.success(t("manage.stages.saved"));
        } catch (failure) {const fields = stageFailureFields(failure); if (fields) setFieldErrors(fields); else toastFailure(failure, failureText(failure, t("manage.stages.saveFailed")));}
        finally {setSaving(false);}
    }

    async function confirm() {
        if (!dialog || busy) return;
        setBusy(true);
        setDialogError("");
        try {
            if (dialog === "close") {
                apply(await updateManageStage(eventID, stage.ID, {CloseNow: true}));
                toast.success(t("manage.stages.closedNow"));
            } else {
                await deleteManageStage(eventID, stage.ID);
                toast.success(t("manage.stages.deleted"));
            }
            setDialog(null);
            void refresh();
            void queryClient.invalidateQueries({queryKey: ["event-exercise-attachments", eventID]});
        } catch (failure) {setDialogError(failureText(failure, t(dialog === "delete" ? "manage.stages.deleteFailed" : "manage.stages.closeFailed")));}
        finally {setBusy(false);}
    }

    const disabled = !canManage;
    // A closed part is history: one line, nothing to edit.
    if (stage.State === "closed") return <li className="event-stage event-stage--closed is-closed" aria-label={t("manage.stages.rowAria", {name: stage.Name})}>
        <strong className="event-stage__title">{stage.Name}</strong>
        <span className="event-stage__when">{formatDateTime(stage.OpensAt)} – {formatDateTime(stage.ClosesAt)}</span>
        {stateTag(stage.State)}
        <StageTeamsLine eventID={eventID} stage={stage} others={stages} canRead={has("event.teams.read")} canEdit={false} />
    </li>;
    return <li className={`event-stage is-${stage.State}`} aria-label={t("manage.stages.rowAria", {name: stage.Name})}>
        <form className="event-stage__form" onSubmit={save}>
            <div className="event-stage__head">
                <div className="event-manage-field event-stage__name"><ManageFieldLabel htmlFor={`stage-name-${stage.ID}`} title={t("manage.stages.name")} help={t("manage.stages.help")} required />
                    <input id={`stage-name-${stage.ID}`} aria-invalid={!!fieldErrors.name || undefined} aria-describedby={fieldErrors.name ? `stage-name-${stage.ID}-error` : undefined} className="event-manage-input" value={draft.Name} maxLength={100} required disabled={disabled}
                        onChange={change => {setFieldErrors(current => ({...current, name: undefined})); setEdit({stageID: stage.ID, value: {...draft, Name: change.target.value}});}} />{fieldErrors.name && <p id={`stage-name-${stage.ID}-error`} className="event-manage-validation" role="alert">{fieldErrors.name}</p>}</div>
                {stateTag(stage.State)}
            </div>
            {!started && <StageStartField id={`stage-start-${stage.ID}`} mode={draft.StartMode} countdown={draft.CountdownSeconds} disabled={disabled}
                onMode={StartMode => setEdit({stageID: stage.ID, value: {...draft, StartMode}})} onCountdown={CountdownSeconds => setEdit({stageID: stage.ID, value: {...draft, CountdownSeconds}})} />}
            <div className="event-manage-fields-two">
                <StageBoundaryField error={fieldErrors.opens} id={`stage-opens-${stage.ID}`} title={t(planned ? "manage.stages.plan.opens" : "manage.stages.opens")} help={stage.State === "upcoming" ? t("manage.stages.windowHelp") : t("manage.stages.openedLocked")}
                    value={locks.opens ? localDateTime(stage.OpensAt) : draft.OpensWithEvent ? localDateTime(lifecycle.StartAt) : draft.OpensAt} bound={!!draft.OpensWithEvent} eventDate={lifecycle.StartAt} opening
                    onChange={value => {setFieldErrors(current => ({...current, opens: undefined})); setEdit({stageID: stage.ID, value: {...draft, OpensAt: value}});}} onBoundChange={bound => setEdit({stageID: stage.ID, value: {...draft, OpensWithEvent: bound}})} disabled={disabled || locks.opens} />
                <StageBoundaryField error={fieldErrors.closes} id={`stage-closes-${stage.ID}`} title={t(planned ? "manage.stages.plan.closes" : "manage.stages.closes")} help={t("manage.stages.windowHelp")}
                    value={locks.closes ? localDateTime(stage.ClosesAt) : draft.ClosesWithEvent ? localDateTime(lifecycle.FinishAt) : draft.ClosesAt} bound={!!draft.ClosesWithEvent} eventDate={lifecycle.FinishAt} opening={false}
                    onChange={value => {setFieldErrors(current => ({...current, closes: undefined})); setEdit({stageID: stage.ID, value: {...draft, ClosesAt: value}});}} onBoundChange={bound => setEdit({stageID: stage.ID, value: {...draft, ClosesWithEvent: bound}})} disabled={disabled || locks.closes} />
            </div>
            <div className="event-stage__foot">
                <StageTeamsLine eventID={eventID} stage={stage} others={stages} canRead={has("event.teams.read")} canEdit={canManage && has("event.teams.update")} />
                {canManage && <div className="event-stage__actions">
                    {stage.State === "open" && has("event.run.control") && <StageExtend eventID={eventID} stage={stage} onDone={() => void refresh()} />}
                    {locks.canClose && <button className="ib-btn" type="button" onClick={() => {setDialogError(""); setDialog("close");}}>{t("manage.stages.closeNow")}</button>}
                    {locks.canDelete && <button className="ib-btn" type="button" onClick={() => {setDialogError(""); setDialog("delete");}}>{t("manage.stages.delete")}</button>}
                    {<EventButton saveDirty={dirty} className="ib-btn ib-btn--primary" type="submit" disabled={saving || !draft.Name.trim() || !countdownOk} busy={saving} busyLabel={t("common.busy.saving")}>{t("manage.stages.save")}</EventButton>}
                </div>}
            </div>
        </form>
        <ConfirmDialog open={dialog !== null} onCancel={() => setDialog(null)} tone="danger" busy={busy} busyLabel={t(dialog === "delete" ? "common.busy.deleting" : "common.busy.closing")} error={dialogError}
            title={t(dialog === "delete" ? "manage.stages.deleteTitle" : "manage.stages.closeNowTitle", {name: stage.Name})}
            description={t(dialog === "delete" ? "manage.stages.deleteBody" : "manage.stages.closeNowBody")}
            confirmLabel={t(dialog === "delete" ? "manage.stages.deleteConfirm" : "manage.stages.closeNowConfirm")} onConfirm={() => void confirm()} />
    </li>;
}

function AddStage({eventID, lifecycle, canManage, onDone}: {eventID: string; lifecycle: ManageLifecycle; canManage: boolean; onDone: () => void}) {
    const t = useT()
    const queryClient = useQueryClient();
    const [name, setName] = useSessionDraftState("new-stage-name", "");
    const [opens, setOpens] = useSessionDraftState("new-stage-opens", "");
    const [closes, setCloses] = useSessionDraftState("new-stage-closes", "");
    const [opensWithEvent, setOpensWithEvent] = useSessionDraftState("new-stage-opens-with-event", false);
    const [closesWithEvent, setClosesWithEvent] = useSessionDraftState("new-stage-closes-with-event", false);
    const [startMode, setStartMode] = useSessionDraftState("new-stage-start-mode", START_BY_SCHEDULE);
    const [countdown, setCountdown] = useSessionDraftState("new-stage-countdown", 10);
    const [saving, setSaving] = useState(false);
    const [fieldErrors, setFieldErrors] = useState<StageFieldErrors>({});
    const opensISO = opensWithEvent ? lifecycle.StartAt : isoOf(opens);
    const closesISO = closesWithEvent ? lifecycle.FinishAt : isoOf(closes);
    // By the button the dates are the plan (the duration and the place for the machines come from it), so they are required too.
    const valid = !!name.trim() && !!opensISO && !!closesISO && Date.parse(opensISO) < Date.parse(closesISO) && (startMode !== START_BY_BUTTON || countdownValid(countdown));

    async function submit(submitEvent: FormEvent) {
        submitEvent.preventDefault();
        if (!valid || !canManage || saving || !opensISO || !closesISO) return;
        setSaving(true);
        setFieldErrors({});
        try {
            await createManageStage(eventID, {Name: name.trim(), OpensAt: opensISO, ClosesAt: closesISO, ...(startMode === START_BY_BUTTON ? {StartMode: startMode, CountdownSeconds: countdown} : {}), OpensWithEvent: opensWithEvent, ClosesWithEvent: closesWithEvent});
            await queryClient.invalidateQueries({queryKey: stagesKey(eventID), exact: true});
            setName("");
            setOpens("");
            setCloses("");
            setOpensWithEvent(false);
            setClosesWithEvent(false);
            setStartMode(START_BY_SCHEDULE);
            setCountdown(10);
                onDone();
            toast.success(t("manage.stages.created"));
        } catch (failure) {const fields = stageFailureFields(failure); if (fields) setFieldErrors(fields); else toastFailure(failure, failureText(failure, t("manage.stages.saveFailed")));}
        finally {setSaving(false);}
    }

    function cancel() {
        setName("");
        setOpens("");
        setCloses("");
        setOpensWithEvent(false);
        setClosesWithEvent(false);
        setStartMode(START_BY_SCHEDULE);
        setCountdown(10);
        setFieldErrors({});
        onDone();
    }

    return <form className="event-stage event-stage--new" onSubmit={submit} aria-label={t("manage.stages.addTitle")}>
        <p className="event-stage__lead">{t("manage.stages.newHelp")}</p>
        <div className="event-manage-field"><ManageFieldLabel htmlFor="new-stage-name" title={t("manage.stages.name")} help={t("manage.stages.help")} required />
                <input aria-invalid={!!fieldErrors.name || undefined} aria-describedby={fieldErrors.name ? "new-stage-name-error" : undefined} id="new-stage-name" className="event-manage-input" value={name} maxLength={100} required disabled={!canManage || saving} onChange={change => {setName(change.target.value); setFieldErrors(current => ({...current, name: undefined}));}} />{fieldErrors.name && <p id="new-stage-name-error" className="event-manage-validation" role="alert">{fieldErrors.name}</p>}</div>
        <StageStartField id="new-stage-start" mode={startMode} countdown={countdown} disabled={!canManage || saving} onMode={setStartMode} onCountdown={setCountdown} />
        <div className="event-manage-fields-two">
            <StageBoundaryField error={fieldErrors.opens} id="new-stage-opens" title={t(startMode === START_BY_BUTTON ? "manage.stages.plan.opens" : "manage.stages.opens")} help={t("manage.stages.windowHelp")}
                value={opensWithEvent ? localDateTime(lifecycle.StartAt) : opens} bound={opensWithEvent} eventDate={lifecycle.StartAt} opening onChange={value => {setOpens(value); setFieldErrors(current => ({...current, opens: undefined}));}} onBoundChange={setOpensWithEvent} disabled={!canManage || saving} />
            <StageBoundaryField error={fieldErrors.closes} id="new-stage-closes" title={t(startMode === START_BY_BUTTON ? "manage.stages.plan.closes" : "manage.stages.closes")} help={t("manage.stages.windowHelp")}
                value={closesWithEvent ? localDateTime(lifecycle.FinishAt) : closes} bound={closesWithEvent} eventDate={lifecycle.FinishAt} opening={false} onChange={value => {setCloses(value); setFieldErrors(current => ({...current, closes: undefined}));}} onBoundChange={setClosesWithEvent} disabled={!canManage || saving} />
        </div>
        <div className="event-stage__foot">
            <div className="event-stage__actions">
                <button className="ib-btn" type="button" onClick={cancel} disabled={saving}>{t("common.cancel")}</button>
                <EventButton className="ib-btn ib-btn--primary" type="submit" disabled={!canManage || saving || !valid} busy={saving} busyLabel={t("common.busy.adding")}>{t("manage.stages.add")}</EventButton>
            </div>
        </div>
    </form>;
}

// “Stages” on the schedule page: the ordered stages with what each state allows, “Close now” and delete behind a confirmation, and the form for the next stage.
export function StagesManager({eventID, lifecycle, canManage}: {eventID: string; lifecycle: ManageLifecycle; canManage: boolean}) {
    // The new-stage form stays behind “Add a stage”; an open draft reopens it after navigation, but being open is not unsaved work.
    const t = useT()
    const [adding, setAdding] = useSessionDraftState("new-stage-open", false, {dirty: () => false});
    // Labs live only until the reservation window ends: no retention control (the field stays in the API).
    const stages = useQuery({
        queryKey: stagesKey(eventID),
        queryFn: () => getManageStages(eventID),
        refetchOnWindowFocus: false, refetchInterval: 30_000, placeholderData: keepPreviousData,
    });

    if (stages.isPending) return <section className="event-manage-section event-stages"><EventLoading compact /></section>;
    if (stages.isError && !stages.data) return <section className="event-manage-section event-stages"><EventLoadError compact message={t("manage.stages.loadFailed")} error={stages.error} onRetry={() => void stages.refetch()} /></section>;

    const items = stages.data ?? [];
    const hasSchedule = lifecycle.Configured && !!lifecycle.StartAt;
    const breaks = shortBreaks(items);
    return <section className="event-manage-section event-stages" aria-labelledby="stages-title">
        <div className="event-manage-section__head"><h2 id="stages-title">{t("manage.stages.title")}</h2><p>{t("manage.stages.help")}</p></div>
        {items.length > 0 && <PartNamesSetting eventID={eventID} disabled={!canManage} />}
        {!hasSchedule && <p className="event-manage-feedback" role="status">{t("manage.stages.needsSchedule")}</p>}
        {items.length === 0 ? <EmptyState picture="list" message={t("manage.stages.empty")} /> : <ol className="event-stage-list">
            {items.map(stage => <StageRow key={stage.ID} eventID={eventID} stage={stage} stages={items} lifecycle={lifecycle} canManage={canManage} />)}
        </ol>}
        {breaks.map(item => <p className="event-manage-feedback" role="status" key={item.name}>{t("manage.stages.shortBreak", {name: item.name, minutes: item.minutes})}</p>)}
        {hasSchedule && canManage && (adding
            ? <AddStage eventID={eventID} lifecycle={lifecycle} canManage={canManage} onDone={() => setAdding(false)} />
            : <div className="event-stages__add"><button className="ib-btn" type="button" onClick={() => setAdding(true)}><Plus size={16} aria-hidden />{t("manage.stages.add")}</button></div>)}
    </section>;
}
