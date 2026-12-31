"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import {CancelChanges} from "@ui/page/CancelChanges";
import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useState, type FormEvent, type ReactNode} from "react";
import Link from "next/link";
import {KeyRound, Lock, UserRound} from "lucide-react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {isVersionConflict} from "@/api/versionConflict";
import {toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {getManageConfig, getManageLifecycle, ManageApiError, putManageConfig, putManageLifecycle, manageConfigInput} from "@/api/manage";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageFieldHelp, ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {getManageSignInCode, putManageSignInCode} from "@/api/entryCode";
import {ApprovalPicture, OpenDoorPicture, ShutDoorPicture} from "@ui/format-pictures/FormatPictures";
import {ChoiceTiles} from "@/components/event/manage/ChoiceTiles";
import {PageAction} from "@/components/event/manage/PageLine";
import {Seg} from "@/components/event/manage/Seg";
import {FormCard} from "@ui/page/FormPage";
import {EventButton} from "@/components/ui/EventButton";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {exerciseListKey} from "@/components/event/manage/exercises/useBoardSets";
import "@/components/event/manage/splitPage.css";


/** actions: what stands in the head of the page beside «Зберегти»; children: the last block of the lower row. */
export function RegistrationSettings({actions, children}: {actions?: ReactNode; children?: ReactNode}) {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const configQuery = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const lifecycleQuery = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false});
    const [edit, setEdit] = useSessionDraftState<{eventID: string; registration: 0 | 1 | 2; joinPolicy: 0 | 1; maxTeams: number | null; allowPseudonyms: boolean; codeSignIn?: boolean} | null>("registration", null);
    const [saving, setSaving] = useState(false);
    // Only a switch the server answers for is shown: without it (no right, or no answer) the rest of the page stays.
    const codeKey = ["event-management-sign-in-code", eventID];
    const codeQuery = useQuery({queryKey: codeKey, queryFn: () => getManageSignInCode(eventID), retry: false, refetchOnWindowFocus: false});
    const config = configQuery.data;
    const lifecycle = lifecycleQuery.data;
    const registration = edit?.eventID === eventID ? edit.registration : config?.Registration;
    const joinPolicy = edit?.eventID === eventID ? edit.joinPolicy : lifecycle?.JoinPolicy;
    const maxTeams = edit?.eventID === eventID ? edit.maxTeams : config?.MaxTeams;
    const allowPseudonyms = edit?.eventID === eventID ? edit.allowPseudonyms : config?.AllowPseudonyms;
    const registrationDirty = config !== undefined && (registration !== config.Registration || maxTeams !== config.MaxTeams || allowPseudonyms !== config.AllowPseudonyms);
    const joinDirty = lifecycle !== undefined && joinPolicy !== lifecycle.JoinPolicy;
    const codeSignIn = edit?.eventID === eventID && edit.codeSignIn !== undefined ? edit.codeSignIn : codeQuery.data;
    // The sign-in by code is for people in the room.
    const codeShown = codeSignIn !== undefined && config?.Venue !== "online";
    const codeDirty = codeShown && codeSignIn !== codeQuery.data;
    const dirty = registrationDirty || joinDirty || codeDirty;
    const maxTeamsError = dirty && maxTeams != null && (!Number.isInteger(maxTeams) || maxTeams < 1) ? t("manage.field.positiveInteger") : "";

    useDraftDirty("registration", config && lifecycle ? dirty : undefined);
    function update(patch: Partial<{registration: 0 | 1 | 2; joinPolicy: 0 | 1; maxTeams: number | null; allowPseudonyms: boolean; codeSignIn: boolean}>) {
        if (registration === undefined || joinPolicy === undefined || maxTeams === undefined || allowPseudonyms === undefined) return;
        setEdit({eventID, registration: patch.registration ?? registration, joinPolicy: patch.joinPolicy ?? joinPolicy, maxTeams: patch.maxTeams === undefined ? maxTeams : patch.maxTeams, allowPseudonyms: patch.allowPseudonyms ?? allowPseudonyms, codeSignIn: patch.codeSignIn ?? (edit?.eventID === eventID ? edit.codeSignIn : undefined)});
    }

    async function save(submitEvent: FormEvent<HTMLFormElement>) {
        submitEvent.preventDefault();
        if (!config || !lifecycle || registration === undefined || allowPseudonyms === undefined || joinPolicy === undefined || maxTeams === undefined || (maxTeams !== null && (!Number.isInteger(maxTeams) || maxTeams < 1)) || !canManage || saving || !dirty || (joinDirty && !lifecycle.Configured)) return;
        setSaving(true);
        const sent = edit;
        try {
            if (registrationDirty) {
                const updated = await putManageConfig(eventID, {...manageConfigInput(config), Registration: registration, MaxTeams: maxTeams, AllowPseudonyms: allowPseudonyms});
                queryClient.setQueryData(["event-management-config", eventID], updated);
                queryClient.setQueryData<typeof event>(["event-manager-public-info"], current => current ? {...current, Registration: updated.Registration} : current);
                // The task list's flag-repeat warnings compare each flag pool with the team limit: re-read only that list
                // (its board stays; the shown list is kept while it loads).
                if (updated.MaxTeams !== config.MaxTeams) void queryClient.invalidateQueries({queryKey: exerciseListKey(eventID), exact: true});
            }
            if (joinDirty) {
                const updated = await putManageLifecycle(eventID, {
                    JoinPolicy: joinPolicy, PublishAt: lifecycle.PublishAt, WithdrawAt: lifecycle.WithdrawAt,
                });
                queryClient.setQueryData(["event-management-lifecycle", eventID], updated);
            }
            if (codeDirty) {
                await putManageSignInCode(eventID, !!codeSignIn);
                queryClient.setQueryData(codeKey, !!codeSignIn);
            }
            setEdit(current => current === sent ? null : current);
            toast.success(t("manage.registration.saved"));
        } catch (failure) {
            const status = failure instanceof ManageApiError ? failure.status : 0;
            if (isVersionConflict(failure)) toastConflict(t("manage.settingsConflict"), () => {setEdit(null); void configQuery.refetch(); void lifecycleQuery.refetch();});
            else toastFailure(failure, status === 409 ? t("manage.settingsConflict") : t("manage.registration.saveFailed"));
        } finally {setSaving(false);}
    }

    const scheduleHint = t("manage.registration.scheduleHint").split("{link}");
    // After the end nobody registers: the settings stay to be read.
    const over = lifecycle?.Status === "finished" || lifecycle?.Status === "withdrawn";
    const locked = !canManage || over;
    const title = t("manage.registration.how");
    if (configQuery.isPending || lifecycleQuery.isPending) return <EventLoading event={event} />;
    if (configQuery.isError || lifecycleQuery.isError || !config || !lifecycle) return <EventLoadError message={t("manage.registration.loadFailed")} error={configQuery.error ?? lifecycleQuery.error} onRetry={() => {void configQuery.refetch(); void lifecycleQuery.refetch();}} />;

    const invalidLimit = maxTeams !== null && maxTeams !== undefined && (!Number.isInteger(maxTeams) || maxTeams < 1);
    // What follows from letting people in: when they may join and how many teams.
    const joining = <div className="registration-join">
        <ManageFieldLabel title={t("manage.registration.joinPeriod")} help={t("manage.registration.joinPeriodHelp")} required />
        <Seg label={t("manage.registration.joinPeriod")} value={String(joinPolicy)} disabled={locked || !lifecycle.Configured} onChange={value => update({joinPolicy: value === "1" ? 1 : 0})}
            options={[{value: "0", label: t("manage.registration.beforeStart")}, {value: "1", label: t("manage.registration.duringEvent")}]} />
        {!lifecycle.Configured && <small className="event-split__muted">{scheduleHint[0]}<Link href="/manage/schedule">{t("manage.registration.scheduleLink")}</Link>{scheduleHint[1]}</small>}
        {config.Participation === 1 && <div className="event-manage-field"><ManageFieldLabel htmlFor="max-teams" title={t("manage.registration.maxTeams")} help={t("manage.registration.maxTeamsHelp")} /><PlainNumberField id="max-teams" aria-invalid={!!maxTeamsError || undefined} aria-describedby={maxTeamsError ? "max-teams-error" : undefined} className="event-manage-input" min={1} value={maxTeams ?? ""} onChange={change => update({maxTeams: change.target.value ? Number(change.target.value) : null})} disabled={locked} placeholder={t("manage.registration.noLimit")} />{maxTeamsError && <p id="max-teams-error" className="event-manage-validation" role="alert">{maxTeamsError}</p>}</div>}
    </div>;
    const switchRow = (label: string, help: string, checked: boolean, onChange: (value: boolean) => void) => <div className="registration-switch">
        <EventSwitch className="event-manage-form__switch" checked={checked} onCheckedChange={onChange} disabled={locked} label={label} />
        <ManageFieldHelp title={label} help={help} />
    </div>;

    return <form method="post" id="event-registration-form" className="event-registration" onSubmit={save}>
        <PageAction>
            {actions}
            {!over && <CancelChanges dirty={dirty} disabled={saving} onCancel={() => setEdit(null)} />}
            {!over && <EventButton form="event-registration-form" saveDirty={dirty} className="ib-btn ib-btn--primary" type="submit" disabled={!canManage || saving || invalidLimit} busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>}
        </PageAction>
        <FormCard title={<>{title}<span className="event-field-required" aria-label={t("manage.fields.requiredField")}>*</span></>}>
            {over && <p className="event-choices__note" role="note"><Lock size={14} aria-hidden="true" />{t("manage.registration.over")}</p>}
            {/* A closed registration has no period and no limit to choose; the saved values stay. */}
            <ChoiceTiles legend={title} value={registration} disabled={locked} onChange={value => update({registration: value})} options={[
                {value: 2, label: t("manage.registration.open"), line: t("manage.registration.openHint"), picture: <OpenDoorPicture />, more: joining},
                {value: 1, label: t("manage.registration.approval"), line: t("manage.registration.approvalHint"), picture: <ApprovalPicture />, more: joining},
                {value: 0, label: t("manage.registration.closed"), line: t("manage.registration.closedHint"), picture: <ShutDoorPicture />},
            ]} />
        </FormCard>
        <div className="registration-blocks">
            <FormCard title={<><UserRound size={16} aria-hidden="true" />{t("manage.registration.participant")}</>}>
                {switchRow(t("manage.registration.pseudonyms"), t("manage.registration.pseudonymsHelp"), !!allowPseudonyms, checked => update({allowPseudonyms: checked}))}
            </FormCard>
            {codeShown && <FormCard title={<><KeyRound size={16} aria-hidden="true" />{t("manage.registration.onSite")}</>}>
                {switchRow(t("manage.signInCode.label"), t("manage.signInCode.help"), !!codeSignIn, checked => update({codeSignIn: checked}))}
            </FormCard>}
            {children}
        </div>
    </form>;
}
