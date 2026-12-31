"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import {CancelChanges} from "@ui/page/CancelChanges";
import {safetyPollMs} from "@/utils/participantSignals";
import {Fragment, useEffect, useRef, useState, type FormEvent} from "react";
import {HoverTooltip} from "@ui/controls/hover-tooltip";
import Link from "next/link";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {Info, Plus, Undo2, X} from "lucide-react";
import {toast} from "react-hot-toast";
import {apiErrorMessage, apiErrorText} from "@/api/apiErrors";
import {missingNames} from "@/components/event/manage/publication";
import {getManageConfig, getManageScoring, manageConfigInput, ManageApiError, putManageConfig} from "@/api/manage";
import {getManageSchedule, putManageSchedule, updateManageStage, type ManageSchedule, type ManageStage} from "@/api/manageStages";
import {isVersionConflict} from "@/api/versionConflict";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";
import {ManageDateField} from "@/components/event/manage/ManageDateField";
import {FixedValue, fixedDate} from "@/components/event/manage/schedule/FixedValue";
import {useManager} from "@/components/event/manage/ManagerShell";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {PartNamesSetting} from "@/components/event/manage/PartNamesSetting";
import {PartBlock, type PartAction} from "@/components/event/manage/schedule/PartBlock";
import {draftSignature, newPart, partOfStage, partsInput, refusedField, savedInstant, scheduleBounds, scheduleErrors, toDraft, spanParts, type ScheduleDraft, type ScheduleErrors} from "@/components/event/manage/schedule/scheduleModel";
import {FormCard, FormPage} from "@ui/page/FormPage";
import {StageExtendDialog} from "@/components/event/manage/StageExtend";
import {localDateTime, shortBreaks} from "@/components/event/manage/stagesModel";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventButton} from "@/components/ui/EventButton";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {useT} from "@/i18n/useT";
import {namedParts, partLabel} from "@/utils/partLabel";
import "@/components/event/manage/stagesManage.css";
import "@/components/event/manage/schedule/schedule.css";

type CountdownDraft = {ShowStart: boolean; ShowFinish: boolean; Minutes: number; Mode: "before_end" | "from_start"};

const validMinutes = (minutes: number) => Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440;
// The minutes only matter while the finish countdown runs in the “last minutes” mode.
const minutesApply = (value: CountdownDraft) => value.ShowFinish && value.Mode === "before_end";
// The server always wants valid minutes, so other modes send the saved value instead of a hidden invalid draft.
const effectiveCountdown = (value: CountdownDraft, saved: CountdownDraft | null, hasEnd: boolean): CountdownDraft => minutesApply(value) && hasEnd || !saved ? value : {...value, Minutes: saved.Minutes};

export default function ManageSchedulePage() {
    const t = useT()
    // The server saves the time for the right of the settings only; an older backend sends no keys.
    const {event, canManage: manages, keys, runLive} = useManager();
    const canManage = manages && (!keys || keys.includes("event.settings.update"));
    const queryClient = useQueryClient();
    const eventID = event.EventID;
    const scheduleKey = ["event-management-schedule", eventID];
    // The parts change their state with time.
    const schedule = useQuery({queryKey: scheduleKey, queryFn: () => getManageSchedule(eventID), refetchInterval: runLive ? safetyPollMs : 30_000, refetchOnWindowFocus: false});
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchInterval: false, refetchOnWindowFocus: false});
    // Time scoring runs to the end of the last part: while it is on, that end cannot be taken away.
    const scoring = useQuery({queryKey: ["event-management-scoring", eventID], queryFn: () => getManageScoring(eventID), refetchOnWindowFocus: false, retry: false});
    // The draft keeps the version it was started from: a save over someone else's change is refused.
    const [edited, setEdited] = useSessionDraftState<{eventID: string; version: string; value: ScheduleDraft} | null>("schedule-parts", null);
    const [countdownEdited, setCountdownEdited] = useSessionDraftState<{eventID: string; value: CountdownDraft} | null>("countdown", null);
    const [saving, setSaving] = useState(false);
    const [refused, setRefused] = useState<ScheduleErrors>({});
    const [asked, setAsked] = useState<{action: Exclude<PartAction, "delete">; stage: ManageStage} | null>(null);
    const [busy, setBusy] = useState(false);
    const [dialogError, setDialogError] = useState("");
    // The part just added: its end is what is asked next.
    const added = useRef<string | null>(null);
    useEffect(() => {
        if (!added.current) return;
        document.getElementById(`part-${added.current}-closes`)?.focus();
        added.current = null;
    });

    const data = schedule.data;
    const stages = data?.Parts ?? [];
    const lifecycle = data?.Lifecycle;
    const saved = data ? toDraft(data.Lifecycle, data.Parts) : null;
    const mine = edited?.eventID === eventID ? edited : null;
    const draft = mine?.value ?? saved;
    const dirty = !!draft && !!saved && draftSignature(draft) !== draftSignature(saved);
    const change = (value: ScheduleDraft) => {if (!data) return; setRefused({}); setEdited({eventID, version: mine?.version ?? data.Version, value});};

    const savedCountdown: CountdownDraft | null = config.data ? {ShowStart: config.data.ShowStartCountdown, ShowFinish: config.data.ShowFinishCountdown, Minutes: config.data.FinishCountdownMinutes, Mode: config.data.FinishCountdownMode} : null;
    const countdown = countdownEdited?.eventID === eventID ? countdownEdited.value : savedCountdown;
    const setCountdown = (value: CountdownDraft) => setCountdownEdited({eventID, value});
    // Without an end there is nothing to count down to; the choice is kept for when an end is set.
    // The event ends with its last part.
    const hasEnd = !!draft?.Parts.at(-1)?.ClosesAt;
    const finishShown = !!countdown?.ShowFinish && hasEnd;
    const minutesValid = !countdown || !finishShown || !minutesApply(countdown) || validMinutes(countdown.Minutes);
    const countdownDirty = !!countdown && JSON.stringify(effectiveCountdown(countdown, savedCountdown, hasEnd)) !== JSON.stringify(savedCountdown);

    useDraftDirty("schedule-parts", saved ? dirty : undefined);
    useDraftDirty("countdown", savedCountdown ? countdownDirty : undefined);

    // Nothing is said about a new event's empty fields before something is filled in.
    // «Now» as the page read it: a date moved into the past is refused; the server judges the exact second.
    const limits = {from: lifecycle?.AccessFrom, until: lifecycle?.AccessUntil, now: schedule.dataUpdatedAt || undefined};
    const invalid = draft ? scheduleErrors(draft, stages, limits) : {};
    const lastPart = draft?.Parts.at(-1);
    if (scoring.data?.Mode === 3 && lastPart && !lastPart.ClosesAt) invalid[`${lastPart.key}.ClosesAt`] = t("manage.schedule.validation.endForScoring");
    const errors: ScheduleErrors = {...(lifecycle?.Configured || dirty ? invalid : {}), ...refused};
    // A copied schedule waits for the organiser to save it, changed or not.
    const unchecked = !!lifecycle && lifecycle.PublishMissing.includes("copy_unchecked");
    const scheduleToSave = dirty || unchecked || (!!lifecycle && !lifecycle.Configured);
    const ready = canManage && !saving && config.data?.Participation !== null && (scheduleToSave || countdownDirty)
        && (!scheduleToSave || Object.keys(invalid).length === 0) && minutesValid;

    async function save(submit: FormEvent<HTMLFormElement>) {
        submit.preventDefault();
        if (!ready || !draft || !data || !countdown || !config.data) return;
        setSaving(true);
        setRefused({});
        try {
            if (scheduleToSave) {
                const updated = await putManageSchedule(eventID, {
                    Version: mine?.version ?? data.Version,
                    JoinPolicy: data.Lifecycle.JoinPolicy,
                    PublishAt: savedInstant(draft.PublishAt, data.Lifecycle.PublishAt),
                    WithdrawAt: draft.Closes ? savedInstant(draft.WithdrawAt, data.Lifecycle.WithdrawAt) : null,
                    Parts: partsInput(draft, data.Parts),
                });
                queryClient.setQueryData<ManageSchedule>(scheduleKey, updated);
                queryClient.setQueryData(["event-management-lifecycle", eventID], updated.Lifecycle);
                void queryClient.invalidateQueries({queryKey: ["event-management-stages", eventID], exact: true});
                // Changes made while the save ran stay; the new parts take the IDs the server gave them.
                setEdited(current => !current || current.value === draft ? null : {...current, version: updated.Version, value: {...current.value,
                    Parts: current.value.Parts.map(part => {const index = draft.Parts.findIndex(item => item.key === part.key); return part.ID === null && index >= 0 && updated.Parts[index] ? {...part, ID: updated.Parts[index].ID} : part;})}});
            }
            if (countdownDirty) {
                const sent = effectiveCountdown(countdown, savedCountdown, hasEnd);
                const updated = await putManageConfig(eventID, {
                    ...manageConfigInput(config.data),
                    ShowStartCountdown: sent.ShowStart, ShowFinishCountdown: sent.ShowFinish, FinishCountdownMinutes: sent.Minutes, FinishCountdownMode: sent.Mode,
                });
                queryClient.setQueryData(["event-management-config", eventID], updated);
                setCountdownEdited(current => current?.value === countdown ? null : current);
            }
            toast.success(t("manage.schedule.saved"));
        } catch (failure) {
            const status = failure instanceof ManageApiError ? failure.status : 0;
            const code = failure instanceof ManageApiError ? failure.code : undefined;
            const field = failure instanceof ManageApiError ? refusedField(draft, failure.context) : null;
            if (isVersionConflict(failure)) toastConflict(t("manage.schedule.error.conflict"), () => {setEdited(null); setCountdownEdited(null); void schedule.refetch(); void config.refetch();});
            else if (field && (status === 400 || status === 409)) setRefused({[field]: apiErrorMessage(code, t("manage.schedule.error.rejected"))});
            else toastFailure(failure, status === 409 ? apiErrorMessage(code, t("manage.schedule.error.conflict")) : status === 400 ? apiErrorMessage(code, t("manage.schedule.error.rejected")) : t("manage.schedule.error.saveFailed"));
        } finally { setSaving(false); }
    }

    // Closing and extending act at once; the draft moves on to the schedule that came of it.
    async function reload(stageID: string) {
        const fresh = (await schedule.refetch()).data;
        void queryClient.invalidateQueries({queryKey: ["event-management-lifecycle", eventID], exact: true});
        void queryClient.invalidateQueries({queryKey: ["event-management-stages", eventID], exact: true});
        void queryClient.invalidateQueries({queryKey: ["event-exercise-attachments", eventID]});
        if (!fresh) return;
        const part = fresh.Parts.find(item => item.ID === stageID);
        setEdited(current => current && {...current, version: fresh.Version, value: {...current.value,
            Parts: current.value.Parts.map(item => item.ID === stageID && part ? {...item, ClosesAt: partOfStage(part).ClosesAt} : item)}});
    }

    async function confirm() {
        if (!asked || busy) return;
        const {stage} = asked;
        setBusy(true);
        setDialogError("");
        try {
            await updateManageStage(eventID, stage.ID, {CloseNow: true});
            await reload(stage.ID);
            toast.success(t("manage.stages.closedNow"));
            setAsked(null);
        } catch (failure) {setDialogError(apiErrorText(failure, t("manage.stages.closeFailed")));}
        finally {setBusy(false);}
    }

    if (config.isError || (schedule.isError && !data)) return <EventLoadError message={t("manage.schedule.loadFailed")} error={schedule.error ?? config.error} onRetry={() => { void schedule.refetch(); void config.refetch(); }} />;
    if (config.isPending || !data || !draft || !lifecycle || !countdown) return <EventLoading event={event} />;

    const published = lifecycle.Status !== "not_published";
    const last = draft.Parts.length - 1;
    const breaks = shortBreaks(stages);
    // Saved parts taken out of the form: they go with «Save», until then they can be brought back.
    const removed = stages.filter(stage => !draft.Parts.some(part => part.ID === stage.ID));
    const restore = (stage: ManageStage) => {
        const order = (id: string | null) => {const index = stages.findIndex(item => item.ID === id); return index < 0 ? stages.length : index;};
        const after = draft.Parts.findIndex(part => order(part.ID) > order(stage.ID));
        const parts = [...draft.Parts];
        parts.splice(after < 0 ? parts.length : after, 0, partOfStage(stage));
        change({...draft, Parts: parts});
    };

    // The quiet line between two parts: how long the break is.
    // The window of every date, for the calendars.
    const bounds = scheduleBounds(draft, stages, limits);
    const local = (value: number | undefined) => value === undefined ? undefined : localDateTime(new Date(value).toISOString());
    const windowOf = (field: string) => ({min: local(bounds[field]?.min), max: local(bounds[field]?.max)});
    const open = !draft.Parts[draft.Parts.length - 1].ClosesAt;
    const addPart = () => {
        const key = `new-${Date.now()}-${draft.Parts.length}`;
        change({...draft, Parts: [...draft.Parts, {...newPart(key), OpensAt: draft.Parts[draft.Parts.length - 1].ClosesAt}]});
        added.current = key;
    };
    const gap = (index: number) => {
        const from = new Date(draft.Parts[index - 1]?.ClosesAt || Number.NaN).getTime(), to = new Date(draft.Parts[index]?.OpensAt || Number.NaN).getTime();
        if (!(to > from)) return null;
        const {days, hours, minutes} = spanParts(to - from);
        const time = [days && t("manage.schedule.line.days", {n: days}), hours && t("manage.schedule.line.hours", {n: hours}), minutes && t("manage.schedule.line.minutes", {n: minutes})].filter(Boolean).join(" ");
        return <p className="event-time__gap">{t("manage.schedule.line.gap", {time})}</p>;
    };
    const partsHelp = [
        {lead: t("manage.schedule.parts.help.partName"), text: t("manage.schedule.parts.help.part")},
        {lead: t("manage.schedule.parts.help.breakName"), text: t("manage.schedule.parts.help.break")},
        {lead: t("manage.stages.start"), text: t("manage.schedule.parts.help.start")},
        {lead: t("manage.stages.after"), text: t("manage.schedule.parts.help.after")},
    ];
    const blocked = !canManage || config.data.Participation === null || (lifecycle.PublishHeld && lifecycle.PublishMissing.length > 0) || !lifecycle.Infrastructure.CanStart;

    return <FormPage method="post" id="event-schedule-form" className="event-manage-schedule event-time-page" aria-label={t("manage.schedule.title")} onSubmit={save}>
        <PageName>{t("manage.schedule.title")}</PageName>
        <PageAction>
            <CancelChanges dirty={dirty || countdownDirty} disabled={saving} onCancel={() => {setEdited(null); setCountdownEdited(null); setRefused({});}} />
            <EventButton form="event-schedule-form" saveDirty={scheduleToSave || countdownDirty} className="ib-btn ib-btn--primary" type="submit" disabled={!ready} busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>
        </PageAction>
        {blocked && <div className="event-time__notices">
            {!canManage && <div className="event-manage-notice event-time__notice" role="status"><Info size={18} />{t("manage.schedule.readOnly")}</div>}
            {config.data.Participation === null && <div className="event-manage-notice event-time__notice" role="status"><Info size={18} /><span>{t("manage.schedule.chooseFormatBefore")}<Link href="/manage/participation">{t("manage.schedule.chooseFormatLink")}</Link>{t("manage.schedule.chooseFormatAfter")}</span></div>}
            {lifecycle.PublishHeld && lifecycle.PublishMissing.length > 0 && <div className="event-manage-feedback event-manage-feedback--error" role="status">{lifecycle.PublishMissing.includes("copy_unchecked") && lifecycle.PublishMissing.length === 1 ? t("manage.schedule.publishHeldCopy") : t("manage.schedule.publishHeld", {missing: missingNames(lifecycle.PublishMissing)})}</div>}
            {!lifecycle.Infrastructure.CanStart && <div className="event-manage-feedback event-manage-feedback--error" role="status">{lifecycle.Infrastructure.Reason ? t("manage.schedule.infraNotReadyReason", {reason: lifecycle.Infrastructure.Reason}) : t("manage.schedule.infraNotReady")}</div>}
        </div>}

        <div className="event-time__pair">
            <FormCard title={t("manage.schedule.access")}>
                <div className="event-time__row">
                    {published && lifecycle.PublishAt ? <FixedValue id="publish-at" title={t("manage.schedule.from")} value={fixedDate(lifecycle.PublishAt)} reason={t("manage.schedule.publishedHelp")} />
                        : <ManageDateField id="publish-at" title={t("manage.schedule.from")} {...windowOf("PublishAt")} value={draft.PublishAt} required disabled={!canManage} error={errors.PublishAt} onChange={PublishAt => change({...draft, PublishAt})} />}
                    <div className="event-time__closes">
                        {/* An empty date is «never closes»: choosing one closes, the cross opens again. */}
                        <ManageDateField id="withdraw-at" title={t("manage.schedule.until")} {...windowOf("WithdrawAt")} value={draft.Closes ? draft.WithdrawAt : ""} required={false} disabled={!canManage} placeholder={t("manage.schedule.withdraw.never")} error={errors.WithdrawAt} onChange={WithdrawAt => change({...draft, WithdrawAt, Closes: !!WithdrawAt})} />
                        {canManage && draft.Closes && <HoverTooltip text={t("manage.schedule.withdraw.clear")}><button type="button" className="ib-icon-btn event-time__clear" aria-label={t("manage.schedule.withdraw.clear")} onClick={() => change({...draft, Closes: false})}><X size={16} aria-hidden="true" /></button></HoverTooltip>}
                    </div>
                </div>
            </FormCard>

            <FormCard title={t("manage.schedule.countdown.card")}>
                <div className="event-time__shown">
                    <div className="event-manage-field"><span className="event-time__label">{t("manage.schedule.countdown.startSwitch")}</span>
                        <div className="event-time__toggle"><EventSwitch checked={countdown.ShowStart} onCheckedChange={ShowStart => setCountdown({...countdown, ShowStart})} disabled={!canManage} ariaLabel={t("manage.schedule.countdown.startSwitch")} /></div>
                    </div>
                    <div className="event-manage-field"><span className="event-time__label">{t("manage.schedule.countdown.finishSwitch")}</span>
                        {(() => {
                            const select = <EventSelect ariaLabel={t("manage.schedule.countdown.finishSwitch")} disabled={!canManage || !hasEnd} value={finishShown ? countdown.Mode : "off"}
                                onValueChange={mode => setCountdown(mode === "off" ? {...countdown, ShowFinish: false} : {...countdown, ShowFinish: true, Mode: mode as CountdownDraft["Mode"]})}
                                options={[{value: "off", label: t("manage.schedule.countdown.off")}, {value: "from_start", label: t("manage.schedule.countdown.whole")}, {value: "before_end", label: t("manage.schedule.countdown.last")}]} />;
                            return hasEnd ? select : <HoverTooltip text={t("manage.schedule.countdown.noEnd")} describe tap><span>{select}</span></HoverTooltip>;
                        })()}
                    </div>
                    {finishShown && minutesApply(countdown) && <div className="event-manage-field">
                        <label htmlFor="countdown-finish-minutes">{t("manage.schedule.countdown.minutes")}</label>
                        <PlainNumberField id="countdown-finish-minutes" className="event-manage-input event-time__minutes" min={1} max={1440} value={countdown.Minutes} disabled={!canManage} aria-invalid={!minutesValid} aria-describedby={!minutesValid ? "countdown-finish-minutes-error" : undefined} onChange={input => setCountdown({...countdown, Minutes: Number(input.target.value)})} />
                        {!minutesValid && <p id="countdown-finish-minutes-error" className="event-manage-validation" role="alert">{t("manage.schedule.countdown.minutesRange")}</p>}
                    </div>}
                </div>
            </FormCard>
        </div>

        <FormCard title={t("manage.schedule.parts")} help={partsHelp.map(item => `${item.lead} — ${item.text}`).join("\n")}
            helpContent={<span className="event-time-help">{partsHelp.map(item => <span key={item.lead}><b>{item.lead}</b> — {item.text}</span>)}</span>} actions={<>
            {draft.Parts.length > 1 && namedParts(stages).length > 0 && stages.length > 1 && <PartNamesSetting eventID={eventID} disabled={!canManage} />}
            {canManage && <HoverTooltip text={open ? t("manage.stages.addNeedsEnd") : ""} describe="always" tap><span><button type="button" className="ib-btn" disabled={open} onClick={addPart}><Plus size={16} aria-hidden="true" />{t("manage.stages.add")}</button></span></HoverTooltip>}
        </>}>
            <div className="event-time__parts">
                <div className="event-time__columns" aria-hidden="true">
                    <span />
                    <span>{t("manage.stages.name")}</span>
                    <span>{t("manage.stages.opens")}</span>
                    <span>{t("manage.stages.closes")}</span>
                    <span>{t("manage.stages.start")}</span>
                    <span>{t("manage.stages.after")}</span>
                    <span />
                </div>
                {draft.Parts.map((part, index) => <Fragment key={part.key}>
                    {index > 0 && gap(index)}
                    <PartBlock windows={{opens: windowOf(`${part.key}.OpensAt`), closes: windowOf(`${part.key}.ClosesAt`)}} eventID={eventID} n={index + 1} part={part} stage={stages.find(item => item.ID === part.ID)} stages={stages} last={index === last} only={draft.Parts.length === 1} errors={errors} canManage={canManage}
                        onChange={value => change({...draft, Parts: draft.Parts.map(item => item.key === part.key ? value : item)})}
                        onAction={action => {
                            const stage = stages.find(item => item.ID === part.ID);
                            if (action === "delete") change({...draft, Parts: draft.Parts.filter(item => item.key !== part.key)});
                            else if (stage) {setDialogError(""); setAsked({action, stage});}
                        }} />
                </Fragment>)}
            </div>
            {removed.map(stage => <p className="event-time__removed" role="status" key={stage.ID}><span>{t("manage.stages.removed", {name: partLabel(stage, stages)})}</span>
                <button type="button" className="event-time__quiet" onClick={() => restore(stage)}><Undo2 size={16} aria-hidden="true" />{t("manage.stages.restore")}</button></p>)}
            {breaks.map(item => <p className="event-manage-feedback event-time__notice" role="status" key={item.id}>{t("manage.stages.shortBreak", {name: item.name, minutes: item.minutes})}</p>)}
        </FormCard>
        {asked?.action === "extend" && <StageExtendDialog eventID={eventID} stage={asked.stage} parts={stages} onClose={() => setAsked(null)} onDone={() => void reload(asked.stage.ID)} />}
        <ConfirmDialog open={asked?.action === "close"} onCancel={() => setAsked(null)} tone="danger" busy={busy} busyLabel={t("common.busy.closing")} error={dialogError}
            title={t("manage.stages.closeNowTitle")} subject={asked ? partLabel(asked.stage, stages) : undefined} description={t("manage.stages.closeNowBody")}
            confirmLabel={t("manage.stages.closeNowConfirm")} onConfirm={() => void confirm()} />
    </FormPage>;
}
