"use client";

import {useState} from "react";
import {useQuery, useQueryClient, type UseQueryResult} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {ClipboardList, Lock, Pencil} from "lucide-react";
import {apiErrorText} from "@/api/apiErrors";
import {uploadManageAnswerFile} from "@/api/answerFiles";
import {ManageApiError} from "@/api/manage";
import type {FormField, ParticipantForm} from "@/api/manageParticipantForm";
import {putManageParticipantAnswers, ANSWERS_CHANGED} from "@/api/manageParticipants";
import {getManageStaffFields, putManageStaffFields, type StaffScope} from "@/api/manageStaffFields";
import {updateManageTeam} from "@/api/manageTeams";
import type {ParticipantAnswer, ParticipantAnswers} from "@/api/participantForm";
import {EventLoadError} from "@/components/event/EventLoadError";
import {TeamFieldsInputs} from "@/components/event/TeamFieldsInputs";
import {serverFieldErrors} from "@/components/event/answerErrors";
import {EventButton} from "@/components/ui/EventButton";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {useT} from "@/i18n/useT";
import {formatDateTime} from "@/utils/dateTime";
import {LoadingArea} from "@host/components/ui/spinner";
import {sameAnswer} from "../../participation/answersModel";
import {AnswerValue} from "../FieldColumns";
import {formFields} from "../listColumns";
import {isFormField} from "../participantFormEditor";
import {PanelBlock} from "./PanelBlock";
import {Sign} from "./Sign";

const empty = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/**
 * The answers about a person or a team as text, the fields only organisers see among them with a lock, and one pencil
 * that edits them in place. The server keeps the two kinds apart; here they are saved together.
 */
export function PanelFields({eventID, scope, subjectID, title, source, answers, erased = [], canEdit, team, onSaved}: {
    eventID: string;
    scope: StaffScope;
    subjectID: string;
    title: string;
    /** The fields that are asked. */
    source: UseQueryResult<ParticipantForm | null>;
    answers: Record<string, unknown>;
    erased?: readonly string[];
    canEdit: boolean;
    /** A team: its name is one of the rows. */
    team?: {name: string; hidden: boolean};
    onSaved: () => Promise<void>;
}) {
    const t = useT()
    const queryClient = useQueryClient();
    const form = source.data;
    const fields = formFields(form?.Document.blocks);
    const hasStaff = fields.some(field => field.staffOnly);
    const staffKey = ["event-staff-fields", eventID, scope, subjectID];
    const staff = useQuery({queryKey: staffKey, queryFn: () => getManageStaffFields(eventID, scope, subjectID), enabled: hasStaff, refetchOnWindowFocus: false});
    const [editing, setEditing] = useState(false);
    // Only what was changed, and what stood there when it was: a newer answer of the person is not overwritten.
    const [draft, setDraft] = useState<ParticipantAnswers>({});
    const [seen, setSeen] = useState<Record<string, unknown>>({});
    const [name, setName] = useState(team?.name ?? "");
    const [busy, setBusy] = useState(false);
    const [refused, setRefused] = useState<Record<string, string>>({});
    const [nameError, setNameError] = useState("");
    const [error, setError] = useState("");

    const stored = {...answers, ...staff.data?.Values} as ParticipantAnswers;
    const values = {...stored, ...draft};
    // A participant's file stays theirs to replace.
    const editable = fields.filter(field => !(scope === "participant" && field.input === "file" && !field.staffOnly));
    const changed = editable.filter(field => field.key in draft && !sameAnswer(field, stored[field.key], draft[field.key]));
    const newName = team && name.trim() !== team.name ? name.trim() : "";
    const dirty = changed.length > 0 || !!newName;
    const extra = Object.keys(answers).filter(key => !fields.some(field => field.key === key));
    const filled = fields.filter(field => !empty(stored[field.key])).length;

    if (!team && !source.isPending && !source.isError && !fields.length && !extra.length) return null;

    function open() {setDraft({}); setSeen({}); setName(team?.name ?? ""); setRefused({}); setNameError(""); setError(""); setEditing(true);}
    function change(key: string, value: ParticipantAnswer) {
        setSeen(current => key in current ? current : {...current, [key]: stored[key] ?? null});
        setDraft(current => ({...current, [key]: value}));
        setRefused(current => {const next = {...current}; delete next[key]; return next;});
        setError("");
    }

    async function save() {
        setBusy(true); setRefused({}); setNameError(""); setError("");
        const pick = (list: FormField[]) => Object.fromEntries(list.map(field => [field.key, draft[field.key]])) as ParticipantAnswers;
        const own = pick(changed.filter(field => !field.staffOnly)), organisers = pick(changed.filter(field => field.staffOnly));
        const done: string[] = [];
        let failed = false;
        const refuse = (sent: ParticipantAnswers, failure: unknown) => {
            failed = true;
            const found = serverFieldErrors(form?.Document.blocks, sent, failure);
            if (found) setRefused(current => ({...current, ...found}));
            else setError(apiErrorText(failure, t("manage.people.panel.saveFailed")));
        };
        if (team && (newName || Object.keys(own).length)) {
            // The team's call takes all its ordinary answers at once.
            const all = Object.fromEntries(fields.filter(field => !field.staffOnly && field.key in values).map(field => [field.key, values[field.key]])) as ParticipantAnswers;
            try {
                await updateManageTeam(eventID, subjectID, {Name: name.trim(), Hidden: team.hidden, ...(fields.length ? {Fields: all} : {})});
                done.push(...Object.keys(own));
            } catch (failure) {
                if (serverFieldErrors(form?.Document.blocks, all, failure)) refuse(all, failure);
                else {failed = true; setNameError(apiErrorText(failure, t("manage.people.teamSaveFailed")));}
            }
        } else if (!team && Object.keys(own).length) {
            try {
                await putManageParticipantAnswers(eventID, subjectID, own, Object.fromEntries(Object.keys(own).map(key => [key, seen[key] ?? null])));
                done.push(...Object.keys(own));
            } catch (failure) {
                if (failure instanceof ManageApiError && failure.code === ANSWERS_CHANGED) {
                    // The newer answer takes the place of ours; the rest of what was typed stays.
                    failed = true;
                    const key = String(failure.context?.field ?? "");
                    setDraft(current => {const next = {...current}; delete next[key]; return next;});
                    setSeen(current => {const next = {...current}; delete next[key]; return next;});
                    setRefused(current => ({...current, [key]: apiErrorText(failure, t("manage.people.panel.saveFailed"))}));
                } else refuse(own, failure);
            }
        }
        if (Object.keys(organisers).length) {
            try {
                queryClient.setQueryData(staffKey, await putManageStaffFields(eventID, scope, subjectID, organisers));
                done.push(...Object.keys(organisers));
            } catch (failure) {refuse(organisers, failure);}
        }
        try {await onSaved();} catch {/* the page says it itself */}
        setDraft(current => Object.fromEntries(Object.entries(current).filter(([key]) => !done.includes(key))) as ParticipantAnswers);
        setBusy(false);
        if (!failed) {setEditing(false); toast.success(t("manage.people.panel.saved"));}
    }

    const lock = <EventTooltip content={t("manage.people.panel.organisersOnly")} silent>{() => <span className="people-lock" role="img" aria-label={t("manage.people.panel.organisersOnly")} tabIndex={0}><Lock size={12} aria-hidden="true" /></span>}</EventTooltip>;
    const editButton = canEdit && !editing && !!form && !(hasStaff && !staff.data) && <Sign label={t("manage.people.panel.edit", {block: title})} icon={Pencil} onClick={open} />;

    return <PanelBlock id={`${scope}-fields`} icon={ClipboardList} title={title} sum={fields.length ? t("manage.people.panel.filled", {filled, total: fields.length}) : undefined} action={editButton}>
        {source.isError ? <EventLoadError compact message={t("manage.staffFields.loadFailed")} error={source.error} onRetry={() => void source.refetch()} />
            : source.isPending || (hasStaff && staff.isPending) ? <LoadingArea compact className="h-16" />
            : hasStaff && staff.isError ? <EventLoadError compact message={t("manage.staffFields.loadFailed")} error={staff.error} onRetry={() => void staff.refetch()} />
            : editing && form ? <>
                {team && <div className="ib-field"><label className="ib-field__label" htmlFor={`team-name-${subjectID}`}>{t("manage.people.team.name")}</label>
                    <input id={`team-name-${subjectID}`} className="ib-input" value={name} minLength={3} maxLength={64} aria-invalid={!!nameError} aria-describedby={nameError ? `team-name-${subjectID}-error` : undefined} onChange={event => {setName(event.target.value); setNameError("");}} />
                    {nameError && <p className="ib-field__error" id={`team-name-${subjectID}-error`} role="alert">{nameError}</p>}</div>}
                <TeamFieldsInputs form={{...form, Enabled: true, Required: false, Document: {blocks: form.Document.blocks.filter(block => !isFormField(block) || editable.some(field => field.key === block.key))}}}
                    erased={erased} answers={values} errors={refused} disabled={busy} upload={(key, file) => uploadManageAnswerFile(eventID, scope, key, file)} mark={field => field.staffOnly ? lock : null} onChange={change} />
                {error && <p className="ib-field__error" role="alert">{error}</p>}
                <div className="people-acts">
                    <EventButton className="ib-btn ib-btn--primary" type="button" saveDirty={dirty} busy={busy} busyLabel={t("common.busy.saving")} disabled={!!team && name.trim().length < 3} onClick={() => void save()}>{t("common.save")}</EventButton>
                    <button className="ib-btn" type="button" disabled={busy} onClick={() => setEditing(false)}>{t("common.cancel")}</button>
                </div>
            </> : <dl className="people-rows">
                {team && <><dt>{t("manage.people.team.name")}</dt><dd>{team.name}</dd></>}
                {fields.map(field => <div className="people-rows__pair" key={field.key}>
                    <dt>{field.label || field.key}{field.staffOnly && lock}</dt>
                    <dd>{!empty(stored[field.key]) ? <AnswerValue eventID={eventID} value={stored[field.key]} /> : erased.includes(field.key) ? t("forms.erased") : "—"}</dd>
                </div>)}
                {extra.map(key => <div className="people-rows__pair" key={key}><dt>{key}</dt><dd><AnswerValue eventID={eventID} value={answers[key]} /></dd></div>)}
            </dl>}
        {staff.data?.Change && <small className="people-note">{t("manage.staffFields.changed", {name: staff.data.Change.ActorName || t("manage.staffFields.unknownActor"), date: formatDateTime(staff.data.Change.At)})}</small>}
    </PanelBlock>;
}
