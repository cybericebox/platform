"use client";

import {useT} from "@/i18n/useT";
import type {ParticipantAnswer, ParticipantAnswers} from "@/api/participantForm";
import type {ParticipantForm} from "@/api/manageParticipantForm";
import {FormQuestions} from "@/components/event/ParticipantFormFields";

// What a participant fills to create a team: its name, then the team questions of the event. The organizer's previews
// show the same component.
export function TeamCreateFields({name, onName, nameError, form, answers, errors, onAnswer, disabled, autoFocus}: {
    name: string; onName: (value: string) => void; nameError?: string;
    form: ParticipantForm | null | undefined; answers: ParticipantAnswers; errors?: Record<string, string>; onAnswer: (key: string, value: ParticipantAnswer) => void;
    disabled?: boolean; autoFocus?: boolean;
}) {
    const t = useT()
    return <>
        <label className="ib-field"><span className="ib-field__label">{t("participation.team.name")}</span><input className="ib-input" aria-invalid={!!nameError || undefined} aria-describedby={nameError ? "create-team-name-error" : undefined} value={name} onChange={event => onName(event.target.value)} maxLength={64} disabled={disabled} autoFocus={autoFocus} />{nameError && <span className="ib-field__error" id="create-team-name-error" role="alert">{nameError}</span>}</label>
        {/* The same questions, drawn by the same fields, as the person's own form. */}
        {form?.Enabled && <fieldset className="grid min-w-0 gap-5 border-0 p-0 m-0" disabled={disabled}><FormQuestions form={form} answers={answers} errors={errors} idPrefix="team" scope="team" onChange={next => {
            for (const key of new Set([...Object.keys(answers), ...Object.keys(next)])) if (next[key] !== answers[key]) onAnswer(key, next[key] ?? "");
        }} /></fieldset>}
    </>;
}
