"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import {CancelChanges} from "@ui/page/CancelChanges";
import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import Link from "next/link";
import {HybridPicture, OnlinePicture, OnsitePicture, SoloPicture, TeamsPicture} from "@ui/format-pictures/FormatPictures";
import {getManageSignInCode} from "@/api/entryCode";
import {ChoiceTiles} from "@/components/event/manage/ChoiceTiles";
import "./format.css";
import {FormCard} from "@ui/page/FormPage";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {toast} from "react-hot-toast";
import {isVersionConflict} from "@/api/versionConflict";
import {toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {getManageConfig, getManageLifecycle, ManageApiError, putManageConfig, manageConfigInput, type ManageConfigInput} from "@/api/manage";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {hasCode, isNotEnoughReserved} from "@/components/event/manage/resources/resourcesModel";
import {ApiErrorCode} from "@/api/apiErrors";
import {losingSchema, losingText, type Losing} from "./teamsLosing";
import {NotifyBlock} from "@/components/event/manage/NotifyBlock";
import {useHasKey} from "@/components/event/manage/managerContext";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventButton} from "@/components/ui/EventButton";
import {tPlural} from "@/i18n/t";

export default function ParticipationSettingsPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const configQuery = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const lifecycleQuery = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false});
    const [edit, setEdit] = useSessionDraftState<{eventID: string; value: ManageConfigInput} | null>("participation", null);
    const [saving, setSaving] = useState(false);
    const [confirming, setConfirming] = useState(false);
    // The server's question about the teams a new size leaves outside, and its refusal of a size it cannot hold.
    const [losing, setLosing] = useState<Losing | null>(null);
    const [short, setShort] = useState<{size: number; fits?: number; book: boolean} | null>(null);
    // Whether the captains are told, and the text when the organiser has changed the ready one.
    const [notify, setNotify] = useState(true);
    const [message, setMessage] = useState<string | null>(null);
    const [messageError, setMessageError] = useState("");
    // The key the panel holds for the right to send (`event.comms.send` is the right, not a key).
    const maySend = useHasKey()("event.comms.update");
    // Going online ends the sign-in by code: ask first when it is switched on.
    const code = useQuery({queryKey: ["event-management-sign-in-code", eventID], queryFn: () => getManageSignInCode(eventID), retry: false, refetchOnWindowFocus: false});
    const config = edit?.eventID === eventID ? edit.value : configQuery.data ? manageConfigInput(configQuery.data) : null;
    const update = (patch: Partial<ManageConfigInput>) => {if (config) setEdit({eventID, value: {...config, ...patch}});};
    const dirty = !!config && !!configQuery.data && JSON.stringify(config) !== JSON.stringify(manageConfigInput(configQuery.data));
    useDraftDirty("participation", configQuery.data ? dirty : undefined);
    const locked = !!lifecycleQuery.data?.Configured && lifecycleQuery.data.Status !== "not_published";
    const sizeAllowed = !(config?.Participation === 1 && config.MaxTeamSize < 2 && (config.MaxTeamSize !== configQuery.data?.MaxTeamSize || config.Participation !== configQuery.data?.Participation));
    const valid = sizeAllowed && !!config && config.Participation !== null && (config.Participation !== 1 || (config.MaxTeamSize >= 1 && (!config.MinTeamSize || config.MinTeamSize <= config.MaxTeamSize)));
    // Who competes is fixed by the publication, the team size by the start.
    const started = locked && lifecycleQuery.data?.Status !== "published";
    const disabled = !canManage;
    // A team of one is the individual format: asked of a new size or format, a saved one stays.
    const maxError = dirty && config?.Participation === 1 && (!Number.isInteger(config.MaxTeamSize) || config.MaxTeamSize < 1) ? t("manage.field.positiveInteger")
        : !sizeAllowed ? t("manage.participation.maxAtLeastTwo")
        : config && short?.size === config.MaxTeamSize ? short.fits === undefined ? t("manage.participation.maxNotReserved")
            : tPlural(short.book ? "manage.participation.maxFitsReserved" : "manage.participation.maxFitsStands", short.fits) : "";
    // Booking more helps only when the reservation is what runs short.
    const bookMore = !!maxError && short?.size === config?.MaxTeamSize && !!short?.book;
    const minError = dirty && config?.Participation === 1 && config.MinTeamSize != null && (!Number.isInteger(config.MinTeamSize) || config.MinTeamSize < 1 || config.MinTeamSize > config.MaxTeamSize) ? t("manage.field.teamMinimum") : "";

    const closesCodes = config?.Venue === "online" && configQuery.data?.Venue !== "online" && code.data !== false;

    function submit(submitEvent: FormEvent<HTMLFormElement>) {
        submitEvent.preventDefault();
        if (closesCodes && valid && dirty) setConfirming(true); else void save();
    }

    // The ready text comes from the template of the letter; without a published one there is nothing to offer.
    const defaultMessage = losing?.Message ?? "";
    function closeLosing() {setLosing(null); setMessage(null); setNotify(true); setMessageError("");}
    function confirmLosing() {
        const text = (message ?? defaultMessage).trim();
        const tell = maySend && notify && !!defaultMessage;
        if (tell && !text) {setMessageError(t("manage.participation.notice.empty")); return;}
        void save(losing?.Teams, tell ? text : undefined);
    }

    async function save(teamsLosing?: number, captainsMessage?: string) {
        if (!config || !valid || disabled || saving || !dirty) return;
        setSaving(true);
        try {
            const updated = await putManageConfig(eventID, teamsLosing === undefined ? config
                : {...config, ConfirmedTeamsLosing: teamsLosing, ...(captainsMessage === undefined ? {} : {CaptainsMessage: captainsMessage})});
            queryClient.setQueryData(["event-management-config", eventID], updated);
            queryClient.setQueryData<typeof event>(["event-manager-public-info"], current => current ? {...current, Participation: updated.Participation} : current);
            setEdit(current => current?.value === config ? null : current);
            setConfirming(false);
            closeLosing();
            if (config.Venue === "online") queryClient.setQueryData(["event-management-sign-in-code", eventID], false);
            toast.success(t("manage.participation.saved"));
        } catch (failure) {
            const asked = failure instanceof ManageApiError && hasCode(failure, ApiErrorCode.TeamSizeDropsTeams) ? losingSchema.safeParse(failure.context) : null;
            // Asked again when the number changed between the question and the save.
            setConfirming(false);
            setLosing(asked?.success ? asked.data : null);
            if (asked?.success) return;
            if (isNotEnoughReserved(failure)) {
                const context = (failure as ManageApiError).context;
                setShort({size: config.MaxTeamSize, fits: typeof context?.FitsMax === "number" ? context.FitsMax : undefined, book: context?.Book === true});
            }
            else if (hasCode(failure, ApiErrorCode.TeamSizeLocked)) {toastFailure(failure, t("manage.format.sizeLockedLine")); setEdit(null); void lifecycleQuery.refetch(); void configQuery.refetch();}
            else if (isVersionConflict(failure)) toastConflict(t("manage.settingsConflict"), () => {setEdit(null); void configQuery.refetch();});
            else toastFailure(failure, failure instanceof ManageApiError && failure.status === 409 ? t("manage.participation.locked") : t("manage.participation.saveFailed"));
        }
        finally {setSaving(false);}
    }

    if (configQuery.isPending || lifecycleQuery.isPending) return <EventLoading event={event} />;
    if (configQuery.isError || lifecycleQuery.isError || !config) return <EventLoadError message={t("manage.participation.loadFailed")} error={configQuery.error ?? lifecycleQuery.error} onRetry={() => {void configQuery.refetch(); void lifecycleQuery.refetch();}} />;

    const team = config.Participation === 1;
    const teamSize = <div className="event-format__sizes">
        <div className="event-manage-field"><ManageFieldLabel htmlFor="min-team-size" title={t("manage.format.min")} help={t("manage.participation.minTeamSizeHelp")} /><PlainNumberField id="min-team-size" aria-invalid={!!minError || undefined} aria-describedby={minError ? "min-team-size-error" : undefined} className="event-manage-input" min={1} max={config.MaxTeamSize} placeholder={String(Math.min(2, config.MaxTeamSize || 2))} value={config.MinTeamSize ?? ""} onChange={change => update({MinTeamSize: change.target.value ? Number(change.target.value) : null})} disabled={disabled || started} />{minError && <p id="min-team-size-error" className="event-manage-validation" role="alert">{minError}</p>}</div>
        <div className="event-manage-field"><ManageFieldLabel htmlFor="max-team-size" title={t("manage.format.max")} help={t("manage.participation.maxTeamSizeHelp")} required /><PlainNumberField id="max-team-size" aria-invalid={!!maxError || undefined} aria-describedby={maxError ? "max-team-size-error" : undefined} className="event-manage-input" min={2} value={config.MaxTeamSize} onChange={change => update({MaxTeamSize: Number(change.target.value)})} disabled={disabled || started} />{maxError && <p id="max-team-size-error" className="event-manage-validation" role="alert">{maxError}{bookMore && <> {t("manage.participation.bookMoreBefore")}<Link href="/manage/resources?request=1">{t("manage.participation.bookMoreLink")}</Link>.</>}</p>}</div>
    </div>;
    // Once it cannot change, the sizes are told in words, with why.
    const smallest = config.MinTeamSize ?? Math.min(2, config.MaxTeamSize || 2);
    const fixedSize = <>
        <p className="event-format__fact">{tPlural("manage.format.size", config.MaxTeamSize, {range: smallest === config.MaxTeamSize ? String(smallest) : `${smallest}–${config.MaxTeamSize}`})}</p>
    </>;
    const why = (text: string) => <p className="event-format__why">{text}</p>;
    const lockLine = why(t("manage.format.lockedLine"));
    const teamsMore = !locked ? teamSize
        : started ? <>{fixedSize}{why(t("manage.format.sizeLockedLine"))}</>
        : <>{teamSize}{why(t("manage.format.sizeOpenLine"))}</>;
    // Signing in by code belongs to the registration: a place on site leads there.
    const codes = <p className="event-format__why">{t("manage.format.codesBefore")}<Link href="/manage/registration">{t("manage.format.codesLink")}</Link></p>;
    // The place may change at any time.
    const editable = !!config.Venue || !locked || (team && !started);

    const required = <span className="event-field-required" aria-label={t("manage.fields.requiredField")}>*</span>;
    return <form method="post" id="event-format-form" className="event-manage-settings event-format" onSubmit={submit}>
        <PageName>{t("manage.participation.title")}</PageName>
        <FormCard title={<>{t("manage.format.who")}{required}</>}>
            {/* Said only while it can still be changed; after that the chosen tile says why it cannot. */}
            {!locked && <p className="event-format__note" role="note">{t("manage.participation.lockWarning")}</p>}
            <ChoiceTiles legend={t("manage.format.who")} value={config.Participation} disabled={disabled || locked} onChange={value => update({Participation: value})} options={[
                {value: 1, label: t("manage.format.teams"), line: t("manage.format.teamsHint"), picture: <TeamsPicture />, more: team || !locked ? teamsMore : lockLine},
                {value: 0, label: t("manage.format.solo"), line: t("manage.format.soloHint"), picture: <SoloPicture />, more: locked && !team ? lockLine : undefined},
            ]} />
        </FormCard>
        {config.Venue && <FormCard title={<>{t("manage.format.venue")}{required}</>}>
            <ChoiceTiles legend={t("manage.format.venue")} value={config.Venue} disabled={disabled} onChange={value => update({Venue: value})} options={[
                {value: "online", label: t("manage.format.online"), line: t("manage.format.onlineHint"), picture: <OnlinePicture />},
                {value: "onsite", label: t("manage.format.onsite"), line: t("manage.format.onsiteHint"), picture: <OnsitePicture />, more: codes},
                {value: "hybrid", label: t("manage.format.hybrid"), line: t("manage.format.hybridHint"), picture: <HybridPicture />, more: codes},
            ]} />
        </FormCard>}
        {editable && <PageAction><CancelChanges dirty={dirty} disabled={saving} onCancel={() => setEdit(null)} /><EventButton form="event-format-form" saveDirty={dirty} className="ib-btn ib-btn--primary" type="submit" disabled={disabled || saving || !valid} busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton></PageAction>}
        <ConfirmDialog open={confirming} tone="danger" title={t("manage.format.closeCodesTitle")} description={t("manage.format.closeCodesText")} confirmLabel={t("manage.format.closeCodesConfirm")} busyLabel={t("common.busy.saving")} busy={saving} onCancel={() => setConfirming(false)} onConfirm={() => void save()} />
        <ConfirmDialog open={!!losing} tone="danger" title={t("manage.participation.dropTitle")} description={losing ? losingText(t, losing) : ""} confirmLabel={t("common.save")} busyLabel={t("common.busy.saving")} busy={saving} onCancel={closeLosing} onConfirm={confirmLosing}>
            {/* Never left out without a word: the dialog says why the captains cannot be told. */}
            {losing && !(maySend && !!defaultMessage) && <p className="event-format__why">{t(maySend ? "manage.participation.notice.noTemplate" : "manage.participation.notice.noRight")}</p>}
            {losing && maySend && !!defaultMessage && <NotifyBlock label={t("manage.participation.notice.tell")} textLabel={t("manage.participation.notice.text")} checked={notify} onChecked={setNotify} disabled={saving}
                value={message ?? defaultMessage} defaultValue={defaultMessage} maxLength={1000} error={messageError}
                onChange={value => {setMessage(value); setMessageError("");}}>
                <p>{t("manage.participation.notice.added", {line: losing.Example})}</p>
            </NotifyBlock>}
        </ConfirmDialog>
    </form>;
}
