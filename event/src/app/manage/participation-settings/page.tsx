"use client";

import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {AlertTriangle, Lock} from "lucide-react";
import {toast} from "react-hot-toast";
import {isVersionConflict} from "@/api/versionConflict";
import {toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {getManageConfig, getManageLifecycle, ManageApiError, putManageConfig, manageConfigInput, type ManageConfigInput} from "@/api/manage";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventButton} from "@/components/ui/EventButton";


export default function ParticipationSettingsPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const configQuery = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const lifecycleQuery = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false});
    const [edit, setEdit] = useSessionDraftState<{eventID: string; value: ManageConfigInput} | null>("participation", null);
    const [saving, setSaving] = useState(false);
    const config = edit?.eventID === eventID ? edit.value : configQuery.data ? manageConfigInput(configQuery.data) : null;
    const update = (patch: Partial<ManageConfigInput>) => {if (config) setEdit({eventID, value: {...config, ...patch}});};
    const dirty = !!config && !!configQuery.data && JSON.stringify(config) !== JSON.stringify(manageConfigInput(configQuery.data));
    useDraftDirty("participation", configQuery.data ? dirty : undefined);
    const locked = !!lifecycleQuery.data?.Configured && lifecycleQuery.data.Status !== "not_published";
    const valid = !!config && config.Participation !== null && (config.Participation !== 1 || (config.MaxTeamSize >= 1 && (!config.MinTeamSize || config.MinTeamSize <= config.MaxTeamSize)));
    const disabled = !canManage;
    const maxError = dirty && config?.Participation === 1 && (!Number.isInteger(config.MaxTeamSize) || config.MaxTeamSize < 1) ? t("manage.field.positiveInteger") : "";
    const minError = dirty && config?.Participation === 1 && config.MinTeamSize != null && (!Number.isInteger(config.MinTeamSize) || config.MinTeamSize < 1 || config.MinTeamSize > config.MaxTeamSize) ? t("manage.field.teamMinimum") : "";

    async function save(submitEvent: FormEvent<HTMLFormElement>) {
        submitEvent.preventDefault();
        if (!config || !valid || disabled || saving || !dirty) return;
        setSaving(true);
        try {
            const updated = await putManageConfig(eventID, config);
            queryClient.setQueryData(["event-management-config", eventID], updated);
            queryClient.setQueryData<typeof event>(["event-manager-public-info"], current => current ? {...current, Participation: updated.Participation} : current);
            setEdit(current => current?.value === config ? null : current);
            toast.success(t("manage.participation.saved"));
        } catch (failure) {
            if (isVersionConflict(failure)) toastConflict(t("manage.settingsConflict"), () => {setEdit(null); void configQuery.refetch();});
            else toastFailure(failure, failure instanceof ManageApiError && failure.status === 409 ? t("manage.participation.locked") : t("manage.participation.saveFailed"));
        }
        finally {setSaving(false);}
    }

    if (configQuery.isPending || lifecycleQuery.isPending) return <EventLoading event={event} />;
    if (configQuery.isError || lifecycleQuery.isError || !config) return <EventLoadError message={t("manage.participation.loadFailed")} error={configQuery.error ?? lifecycleQuery.error} onRetry={() => {void configQuery.refetch(); void lifecycleQuery.refetch();}} />;

    return <form className="event-manage-settings event-manage-general" onSubmit={save}>
        <header className="event-manage-heading"><div><h1>{t("manage.participation.title")}</h1><p>{t("manage.participation.subtitle")}</p></div></header>
        <section className="event-manage-section">
            <ManageFieldLabel title={t("manage.participation.title")} help={t("manage.participation.help")} required />
            <div className="event-manage-choice-group" role="radiogroup" aria-label={t("manage.participation.type")}>
                <label><input type="radio" name="participation" checked={config.Participation === 0} onChange={() => update({Participation: 0})} disabled={disabled || locked} /><div className="event-manage-choice-content"><strong>{t("manage.participation.individual.title")}</strong><ul className="event-manage-choice-points"><li>{t("manage.participation.individual.point1")}</li><li>{t("manage.participation.individual.point2")}</li><li>{t("manage.participation.individual.point3")}</li></ul></div></label>
                <label><input type="radio" name="participation" checked={config.Participation === 1} onChange={() => update({Participation: 1})} disabled={disabled || locked} /><div className="event-manage-choice-content"><strong>{t("manage.participation.team.title")}</strong><ul className="event-manage-choice-points"><li>{t("manage.participation.team.point1")}</li><li>{t("manage.participation.team.point2")}</li><li>{t("manage.participation.team.point3")}</li></ul></div></label>
            </div>
            {config.Participation === 1 && <div className="event-manage-fields-two">
                <div className="event-manage-field"><ManageFieldLabel htmlFor="max-team-size" title={t("manage.participation.maxTeamSize")} help={t("manage.participation.maxTeamSizeHelp")} required /><input id="max-team-size" aria-invalid={!!maxError || undefined} aria-describedby={maxError ? "max-team-size-error" : undefined} className="event-manage-input" type="number" min={1} value={config.MaxTeamSize} onChange={change => update({MaxTeamSize: Number(change.target.value)})} disabled={disabled || locked} />{maxError && <p id="max-team-size-error" className="event-manage-validation" role="alert">{maxError}</p>}</div>
                <div className="event-manage-field"><ManageFieldLabel htmlFor="min-team-size" title={t("manage.participation.minTeamSize")} help={t("manage.participation.minTeamSizeHelp")} /><input id="min-team-size" aria-invalid={!!minError || undefined} aria-describedby={minError ? "min-team-size-error" : undefined} className="event-manage-input" type="number" min={1} max={config.MaxTeamSize} placeholder={String(Math.min(2, config.MaxTeamSize || 2))} value={config.MinTeamSize ?? ""} onChange={change => update({MinTeamSize: change.target.value ? Number(change.target.value) : null})} disabled={disabled || locked} />{minError && <p id="min-team-size-error" className="event-manage-validation" role="alert">{minError}</p>}</div>
            </div>}
            {/* Before publication a warning; after it a plain fact, not an error. */}
            {locked
                ? <div className="event-manage-notice" role="note"><Lock size={18} aria-hidden="true" /><span>{t("manage.participation.lockWarning")}</span></div>
                : <div className="event-manage-warning" role="note"><AlertTriangle size={18} aria-hidden="true" /><span>{t("manage.participation.lockWarning")}</span></div>}
        </section>
        {!locked && <section className="event-manage-section">
            <p className="event-manage-readonly-note" data-testid="infrastructure-note">{configQuery.data?.InfrastructureAllowed ? t("manage.participation.infrastructureOn") : t("manage.participation.infrastructureHint")}</p>
        </section>}
        {/* Published individual events have nothing left to edit here. */}
        {!(locked && config.Participation !== 1) && <div className="event-manage-savebar"><EventButton saveDirty={dirty} className="ib-btn ib-btn--primary" type="submit" disabled={disabled || saving || !valid} busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton></div>}
    </form>;
}
