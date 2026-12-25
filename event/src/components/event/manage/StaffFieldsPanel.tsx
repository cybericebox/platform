"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {toastApiError} from "@/components/ui/toastApiError";
import type {FormField, ParticipantForm} from "@/api/manageParticipantForm";
import {getManageStaffFields, putManageStaffFields, type StaffScope} from "@/api/manageStaffFields";
import type {ParticipantAnswers} from "@/api/participantForm";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {TeamFieldsInputs} from "@/components/event/TeamFieldsInputs";
import {EventButton} from "@/components/ui/EventButton";
import {formFields} from "./listColumns";
import {sameAnswer} from "../participation/answersModel";

const changedAt = () => new Intl.DateTimeFormat(getLocale(), {dateStyle: "medium", timeStyle: "short"});

export function hasStaffFields(form: ParticipantForm | null | undefined): boolean {
    return formFields(form?.Document.blocks).some(field => field.staffOnly);
}

// Only the staff-only keys whose value differs from what is saved; a cleared
// field goes as "" (the backend deletes it).
export function changedStaffValues(saved: ParticipantAnswers, draft: ParticipantAnswers, keys: string[], fields: Pick<FormField, "key" | "input">[] = []): ParticipantAnswers {
    const changed: ParticipantAnswers = {};
    for (const key of keys) {
        if (!(key in draft)) continue;
        if (!sameAnswer(fields.find(field => field.key === key) ?? {input: "text"}, saved[key], draft[key])) changed[key] = draft[key];
    }
    return changed;
}

// Staff-only fields of one participant or team, filled by organizers in the
// row's dialog. `answers` are the row's other answers (staff-only conditions
// may depend on them). Participants never receive these values.
export function StaffFieldsPanel({eventID, scope, subjectID, form, answers, erased, canManage, onSaved}: {
    eventID: string;
    scope: StaffScope;
    subjectID: string;
    form: ParticipantForm;
    answers: Record<string, unknown>;
    erased?: readonly string[];
    canManage: boolean;
    onSaved: () => Promise<void> | void;
}) {
    const t = useT()
    const queryClient = useQueryClient();
    const queryKey = ["event-staff-fields", eventID, scope, subjectID];
    const query = useQuery({queryKey, queryFn: () => getManageStaffFields(eventID, scope, subjectID), refetchOnWindowFocus: false});
    const [edited, setEdited] = useSessionDraftState<ParticipantAnswers | null>(`staff-fields-${scope}-${subjectID}`, null, {reconcile: true, dirty: value => !query.data ? undefined : !!value && Object.keys(changedStaffValues(query.data.Values as ParticipantAnswers, value, formFields(form.Document.blocks).filter(field => field.staffOnly).map(field => field.key), formFields(form.Document.blocks))).length > 0});
    const [busy, setBusy] = useState(false);
    const keys = formFields(form.Document.blocks).filter(field => field.staffOnly).map(field => field.key);
    const staffForm = {...form, Enabled: true, Required: false};

    if (query.isPending) return <EventLoading compact label={t("manage.staffFields.loading")} />;
    if (query.isError) return <EventLoadError compact message={t("manage.staffFields.loadFailed")} error={query.error} onRetry={() => void query.refetch()} />;

    const saved = query.data.Values as ParticipantAnswers;
    const draft = edited ?? saved;
    const changed = changedStaffValues(saved, draft, keys, formFields(form.Document.blocks));
    const dirty = Object.keys(changed).length > 0;
    const change = query.data.Change;

    async function save() {
        if (!canManage || busy || !dirty) return;
        setBusy(true);
        try {
            const result = await putManageStaffFields(eventID, scope, subjectID, changed);
            queryClient.setQueryData(queryKey, result);
            setEdited(current => current === draft ? null : current);
            await onSaved();
            toast.success(t("manage.staffFields.saved"));
        } catch (error) {
            toastApiError(error, t("manage.staffFields.saveFailed"));
        } finally {setBusy(false);}
    }

    return <section className="event-manage-staff-fields" aria-label={t("manage.staffFields.title")}>
        <h3>{t("manage.staffFields.title")}</h3>
        <p className="event-manage-staff-fields__note">{t("manage.staffFields.note")}</p>
        <TeamFieldsInputs form={staffForm} staffOnly erased={erased} answers={{...answers, ...draft} as ParticipantAnswers} disabled={!canManage}
            onChange={(key, value) => setEdited({...draft, [key]: value})} />
        <small className="event-manage-staff-fields__change">{change
            ? t("manage.staffFields.changed", {name: change.ActorName || t("manage.staffFields.unknownActor"), date: changedAt().format(new Date(change.At))})
            : t("manage.staffFields.never")}</small>
        {canManage && <div className="event-manage-staff-fields__actions">
            <EventButton saveDirty={dirty} className="ib-btn ib-btn--primary" type="button" busy={busy} busyLabel={t("common.busy.saving")} disabled={busy} onClick={() => void save()}>{t("manage.staffFields.save")}</EventButton>
            <button className="ib-btn" style={{visibility: dirty || busy ? undefined : "hidden"}} type="button" disabled={busy || !dirty} onClick={() => setEdited(null)}>{t("common.cancel")}</button>
        </div>}
    </section>;
}
