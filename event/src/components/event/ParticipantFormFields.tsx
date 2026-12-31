"use client";

import { useT } from "@/i18n/useT"
import {useParticipantPreview, previewAnswerFile} from "./ParticipantPreview";
import type {ParticipantForm} from "@/api/manageParticipantForm";
import type {ParticipantAnswers} from "@/api/participantForm";
import {EventRichTextView} from "@/components/event/content/EventRichTextView";
import {dateModeOf, isFormField} from "@/components/event/manage/participantFormEditor";
import {visibleFieldKeys} from "@/components/event/formVisibility";
import {AnswerFileInput} from "@/components/event/AnswerFileInput";
import {DateAnswerInput} from "@/components/event/DateAnswerInput";
import {isFileAnswer, uploadSelfAnswerFile, type AnswerFile} from "@/api/answerFiles";
import {t} from "@/i18n/t";
import {AnswerChoices} from "@/components/event/AnswerChoices";
import {useAnswerErrors} from "@/components/event/answerErrors";
import {answerError} from "@/components/event/answerCheck";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {FormQuestion, QuestionSelect, questionControlProps} from "@/components/event/FormQuestion";

function present(value: ParticipantAnswers[string] | undefined): boolean {
    return value !== undefined && value !== "" && (!Array.isArray(value) || value.length > 0);
}

// Answers to send with the registration form: only visible, filled fields.
// `send` is false when the form is off or optional and left empty.
export function collectFormAnswers(form: ParticipantForm | null | undefined, answers: ParticipantAnswers, stored?: ParticipantAnswers): {send: boolean; answers: ParticipantAnswers; error?: string; errorKey?: string; errors?: Record<string, string>} {
    const send = !!form?.Enabled && (form.Required || Object.values(answers).some(present));
    const sent: ParticipantAnswers = {};
    if (!send || !form) return {send: false, answers: sent};
    const shown = visibleFieldKeys(form.Document.blocks, answers);
    const errors: Record<string, string> = {};
    for (const block of form.Document.blocks) {
        if (!isFormField(block) || !shown.has(block.key)) continue;
        const answer = answers[block.key];
        const failed = answerError(block, answer, stored?.[block.key]);
        if (block.required && !present(answer)) errors[block.key] = t("forms.field.requiredEmpty");
        else if (failed) errors[block.key] = failed;
        if (present(answer)) sent[block.key] = answer!;
    }
    const first = Object.keys(errors)[0];
    return first ? {send, answers: sent, errors, error: errors[first], errorKey: first} : {send, answers: sent};
}

// Questions the participant cannot change: not editable and already answered
// (an organizer's CSV import prefilled them).
export function lockedFieldKeys(form: ParticipantForm | null | undefined, stored: ParticipantAnswers | undefined): Set<string> {
    const locked = new Set<string>();
    for (const block of form?.Document.blocks ?? []) {
        if (isFormField(block) && !block.editable && present(stored?.[block.key])) locked.add(block.key);
    }
    return locked;
}

const GROUP_INPUTS = new Set(["multi_select", "checkbox", "file", "date"]);

type QuestionsProps = {
    form: ParticipantForm;
    answers: ParticipantAnswers;
    onChange: (answers: ParticipantAnswers) => void;
    idPrefix?: string;
    locked?: ReadonlySet<string>;
    errors?: Readonly<Record<string, string>>;
};

// The questions themselves, the same for a person and for a team; `scope` says whose answer file is uploaded.
// upload stores a “File” answer; by default the person does it on the event site, an organiser passes the /manage upload.
export function FormQuestions({form, answers, onChange, idPrefix = "join", locked, errors, scope = "participant", upload = (key, file) => uploadSelfAnswerFile(scope, key, file)}: QuestionsProps & {scope?: "participant" | "team"; upload?: (key: string, file: File) => Promise<AnswerFile>}) {
    const t = useT()
    const preview = useParticipantPreview();
    const shown = visibleFieldKeys(form.Document.blocks, answers);
    const checks = useAnswerErrors(answers);
    return <>
        {form.Document.blocks.map(block => {
            if (isFormField(block)) {
                if (!shown.has(block.key)) return null;
                const key = block.key;
                const id = `${idPrefix}-${block.id}`;
                const error = errors?.[key] ?? checks.errorFor(block);
                const update = (value: ParticipantAnswers[string]) => onChange({...answers, [key]: value});
                const control = questionControlProps(id, !!block.required, block.help || undefined, error);
                return <FormQuestion key={block.id} id={id} label={block.label} required={!!block.required} help={block.help || undefined} error={error} group={GROUP_INPUTS.has(block.input) || !!block.look} locked={locked?.has(key)} onBlur={checks.leave(key)}>
                    {block.look ? <AnswerChoices field={block} id={id} value={answers[key]} onChange={update} invalid={!!error} describedBy={control["aria-describedby"]} />
                        : block.input === "file" ? <AnswerFileInput id={id} field={block} value={isFileAnswer(answers[key]) ? answers[key] : undefined} upload={file => preview.active ? previewAnswerFile(file) : upload(key, file)} onChange={value => {const next = {...answers}; if (value) next[key] = value; else delete next[key]; onChange(next);}} />
                        : block.input === "date" ? <DateAnswerInput id={id} mode={dateModeOf(block)} value={typeof answers[key] === "string" ? answers[key] : ""} onChange={value => update(value)} ariaLabel={block.label} />
                        : block.input === "long_text" ? <textarea {...control} className="ib-input event-form-textarea" rows={4} value={String(answers[key] ?? "")} onChange={e => update(e.target.value)} />
                        : block.input === "number" ? <input {...control} className="ib-input" type="number" value={typeof answers[key] === "number" ? answers[key] as number : ""} onChange={e => update(e.target.value === "" ? "" : Number(e.target.value))} />
                        : block.input === "checkbox" ? <EventCheckbox className="event-join-choice" id={id} checked={answers[key] === true} onCheckedChange={checked => update(checked)} label={t("common.yes")} />
                        : block.input === "select" ? <QuestionSelect {...control} value={String(answers[key] ?? "")} onChange={update} options={block.options ?? []} />
                        : block.input === "multi_select" ? <div className="event-join-options" id={id}>{(block.options ?? []).map(option => <EventCheckbox className="event-join-choice" key={option} checked={Array.isArray(answers[key]) && (answers[key] as string[]).includes(option)} onCheckedChange={checked => {const previous = Array.isArray(answers[key]) ? answers[key] as string[] : []; update(checked ? [...previous, option] : previous.filter(item => item !== option));}} label={option} />)}</div>
                        : <input {...control} className="ib-input" type="text" value={String(answers[key] ?? "")} onChange={e => update(e.target.value)} />}
                    {locked?.has(key) && <small className="ib-field__hint">{t("forms.field.lockedByOrganizer")}</small>}
                </FormQuestion>;
            }
            if (block.type === "section") return <h3 key={block.id}>{block.label}</h3>;
            if (block.type === "text") return <div className="event-join-markdown" key={block.id}><EventRichTextView value={block.richText} /></div>;
            if (block.type === "divider") return <hr key={block.id} />;
            return null;
        })}
    </>;
}

// `errors` maps a question key to its inline message (a required answer left empty); the
// caller moves focus to the first one (focusFirstInvalid).
export function ParticipantFormFields(props: QuestionsProps) {
    const t = useT()
    // A form that may be skipped still has its starred questions: once anything is filled, they are asked for.
    const starred = props.form.Document.blocks.some(block => isFormField(block) && block.required && !block.staffOnly);
    const hint = props.form.Required ? "forms.field.requiredHint" : starred ? "forms.field.skippableHint" : "forms.field.optionalHint";
    return <div className="event-join-form"><h2>{t("forms.field.title")}</h2><p>{t(hint)}</p>
        <FormQuestions {...props} />
    </div>;
}
