"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {getManageParticipantForm} from "@/api/manageParticipantForm";
import {getManageTeamFields} from "@/api/manageTeamFields";
import {getManageTeamProfile, updateManageTeam} from "@/api/manageTeams";
import type {ParticipantAnswers} from "@/api/participantForm";
import {TeamFieldsInputs} from "@/components/event/TeamFieldsInputs";
import {EventButton} from "@/components/ui/EventButton";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import { tPlural } from "@/i18n/t";
import {AnswersList} from "../FieldColumns";
import {hasStaffFields, StaffFieldsPanel} from "../StaffFieldsPanel";
import {formFields} from "../listColumns";
import {isFormField} from "../participantFormEditor";
import type {Person, Team} from "./peopleModel";

// The answers of the registration form of one person (the staff-only fields have their own panel on the old pages and are
// not shown here).
export function PersonAnswers({eventID, person}: {eventID: string; person: Person}) {
    const t = useT()
    const form = useQuery({queryKey: ["event-management-participant-form", eventID], queryFn: () => getManageParticipantForm(eventID), refetchOnWindowFocus: false});
    const fields = formFields(form.data?.Document.blocks);
    if (fields.filter(field => !field.staffOnly).length === 0) return null;
    return <div className="people-panel__block"><h3>{t("manage.people.panel.answers")}</h3><AnswersList fields={fields} answers={person.answers} erased={person.erased} /></div>;
}

// The staff-only fields of one person: filled by the organisers, never shown to the participant.
export function PersonStaffFields({eventID, person, canManage, onSaved}: {eventID: string; person: Person; canManage: boolean; onSaved: () => Promise<void>}) {
    const form = useQuery({queryKey: ["event-management-participant-form", eventID], queryFn: () => getManageParticipantForm(eventID), refetchOnWindowFocus: false});
    if (!form.data || !hasStaffFields(form.data)) return null;
    return <div className="people-panel__block"><StaffFieldsPanel key={person.id} eventID={eventID} scope="participant" subjectID={person.id} form={form.data} answers={person.answers} erased={person.erased} canManage={canManage} onSaved={onSaved} /></div>;
}

// The staff-only fields of one team.
export function TeamStaffFields({eventID, team, canManage, onSaved}: {eventID: string; team: Team; canManage: boolean; onSaved: () => Promise<void>}) {
    const form = useQuery({queryKey: ["event-management-team-fields", eventID], queryFn: () => getManageTeamFields(eventID), refetchOnWindowFocus: false});
    if (!form.data || !hasStaffFields(form.data)) return null;
    return <div className="people-panel__block"><StaffFieldsPanel key={team.id} eventID={eventID} scope="team" subjectID={team.id} form={form.data} answers={team.fields} erased={team.erasedFields} canManage={canManage} onSaved={onSaved} /></div>;
}

// The result of the team in one line with the link to the results.
export function TeamResultsLine({eventID, team}: {eventID: string; team: Team}) {
    const t = useT()
    const profile = useQuery({queryKey: ["event-management-team-profile", eventID, team.id], queryFn: () => getManageTeamProfile(eventID, team.id), refetchOnWindowFocus: false, retry: false});
    const results = profile.data?.Results;
    if (!results) return null;
    return <div className="people-panel__block"><h3>{t("manage.people.panel.results")}</h3>
        <p className="people-strong">{[
            results.Rank !== null ? t("manage.people.results.place", {place: results.Rank}) : "",
            tPlural("manage.people.results.points", results.Points),
            t("manage.people.results.solved", {count: results.Solved}),
        ].filter(Boolean).join(" · ")}</p>
        <Link className="ib-link" href="/manage/results">{t("manage.people.results.open")}</Link></div>;
}

const staffKeysOf = (fields: ReturnType<typeof formFields>) => new Set(fields.filter(field => field.staffOnly).map(field => field.key));

// The name, the visibility and the team form of one team. The visibility is an instant control (the list changes before the
// server answers); the name and the answers are saved by their own button.
export function TeamEditor({eventID, team, onHidden, onSaved}: {eventID: string; team: Team; onHidden: (hidden: boolean) => void; onSaved: () => Promise<void>}) {
    const t = useT()
    const formQuery = useQuery({queryKey: ["event-management-team-fields", eventID], queryFn: () => getManageTeamFields(eventID), refetchOnWindowFocus: false});
    const fields = formFields(formQuery.data?.Document.blocks);
    const [name, setName] = useState(team.name);
    const [answers, setAnswers] = useState<ParticipantAnswers>(team.fields as ParticipantAnswers);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const dirty = name.trim() !== team.name || JSON.stringify(answers) !== JSON.stringify(team.fields);
    async function save() {
        const staffKeys = staffKeysOf(fields);
        const sent = Object.fromEntries(Object.entries(answers).filter(([key]) => !staffKeys.has(key))) as ParticipantAnswers;
        setBusy(true); setError("");
        try {
            await updateManageTeam(eventID, team.id, {Name: name.trim(), Hidden: team.hidden, ...(fields.length > 0 ? {Fields: sent} : {})});
            toast.success(t("manage.people.done.teamSaved"));
            await onSaved();
        } catch (failure) {
            setError(apiErrorText(failure, t("manage.people.teamSaveFailed")));
        } finally {setBusy(false);}
    }
    return <div className="people-panel__block">
        <div className="ib-field"><label className="ib-field__label" htmlFor={`team-name-${team.id}`}>{t("manage.people.team.name")}</label>
            <input id={`team-name-${team.id}`} className="ib-input" value={name} minLength={3} maxLength={64} aria-invalid={!!error} onChange={event => {setName(event.target.value); setError("");}} /></div>
        {formQuery.data && fields.length > 0 && <TeamFieldsInputs form={{...formQuery.data, Document: {blocks: formQuery.data.Document.blocks.filter(block => !(isFormField(block) && block.staffOnly))}}}
            erased={team.erasedFields} answers={answers} onChange={(key, value) => {setAnswers(current => ({...current, [key]: value})); setError("");}} />}
        {error && <p className="ib-field__error" role="alert">{error}</p>}
        <div className="people-acts">
            <EventButton className="ib-btn ib-btn--primary" type="button" saveDirty={dirty} busy={busy} busyLabel={t("common.busy.saving")} disabled={name.trim().length < 3} onClick={() => void save()}>{t("common.save")}</EventButton>
        </div>
        <div className="people-acts"><EventCheckbox checked={team.hidden} onCheckedChange={onHidden} label={t("manage.people.team.hidden")} /></div>
    </div>;
}
