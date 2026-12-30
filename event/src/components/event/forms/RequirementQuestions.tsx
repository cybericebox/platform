"use client";

import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {isFileAnswer} from "@/api/answerFiles";
import type {FormBlock} from "@/api/manageParticipantForm";
import type {EventFormAnswers} from "@/api/participantEventForms";
import {AnswerFileInput} from "@/components/event/AnswerFileInput";
import {DateAnswerInput} from "@/components/event/DateAnswerInput";
import {FormQuestion, QuestionSelect, questionControlProps} from "@/components/event/FormQuestion";
import {EventRichTextView} from "@/components/event/content/EventRichTextView";
import {dateModeOf, isFormField} from "@/components/event/manage/participantFormEditor";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {AnswerChoices} from "@/components/event/AnswerChoices";
import {useAnswerErrors} from "@/components/event/answerErrors";

export function visible(condition: {fieldKey: string; operator: string; value: string | number | boolean} | undefined, answers: EventFormAnswers): boolean {
    if (!condition) return true;
    const answer = answers[condition.fieldKey];
    if (answer === undefined) return false;
    const equals = String(answer) === String(condition.value);
    return condition.operator === "equals" ? equals : !equals;
}

// The blocks of a form as the participant answers them: the forms page, the window of a requirement and the organiser's preview.
export function RequirementQuestions({blocks, idPrefix, answers, errors, onChange, upload, retention}: {
    blocks: FormBlock[]; idPrefix: string; answers: EventFormAnswers; errors: Record<string, string>;
    /** An undefined value takes the answer away. */
    onChange: (key: string, value: EventFormAnswers[string] | undefined) => void;
    upload: (key: string, file: File) => ReturnType<React.ComponentProps<typeof AnswerFileInput>["upload"]>;
    retention?: {days: number; afterAcceptance?: boolean};
}) {
    const t = useT()
    const checks = useAnswerErrors(answers);
    return <>{blocks.map(block => {
        if (isFormField(block)) {
            if (!visible(block.condition, answers)) return null;
            const key = block.key;
            const fieldID = `${idPrefix}-${block.id}`;
            const error = errors[key] ?? checks.errorFor(block);
            const control = questionControlProps(fieldID, !!block.required, block.help || undefined, error);
            return <FormQuestion key={block.id} id={fieldID} label={block.label} required={!!block.required} help={block.help || undefined} error={error} group={["multi_select", "checkbox", "date", "file"].includes(block.input) || !!block.look} onBlur={checks.leave(key)}>
                {block.look ? <AnswerChoices field={block} id={fieldID} value={answers[key]} onChange={value => onChange(key, value)} invalid={!!error} describedBy={control["aria-describedby"]} />
                    : block.input === "file" ? <AnswerFileInput id={fieldID} field={block} value={isFileAnswer(answers[key]) ? answers[key] : undefined} upload={file => upload(key, file)} onChange={value => onChange(key, value || undefined)} />
                    : block.input === "long_text" ? <textarea {...control} className="ib-input event-form-textarea" rows={4} value={String(answers[key] ?? "")} onChange={e => onChange(key, e.target.value)} />
                    : block.input === "number" ? <input {...control} className="ib-input" type="number" value={typeof answers[key] === "number" ? answers[key] as number : ""} onChange={e => onChange(key, e.target.value === "" ? "" : Number(e.target.value))} />
                    : block.input === "date" ? <DateAnswerInput id={fieldID} mode={dateModeOf(block)} value={typeof answers[key] === "string" ? answers[key] as string : ""} onChange={value => onChange(key, value)} ariaLabel={block.label} />
                    : block.input === "checkbox" ? <EventCheckbox className="event-join-choice" id={fieldID} checked={answers[key] === true} onCheckedChange={checked => onChange(key, checked)} label={t("common.yes")} />
                    : block.input === "select" ? <QuestionSelect {...control} value={String(answers[key] ?? "")} onChange={value => onChange(key, value)} options={block.options ?? []} />
                    : block.input === "multi_select" ? <div className="event-join-options" id={fieldID}>{(block.options ?? []).map((option, index) => <EventCheckbox className="event-join-choice" key={index} checked={Array.isArray(answers[key]) && (answers[key] as string[]).includes(option)} onCheckedChange={checked => {const previous = Array.isArray(answers[key]) ? answers[key] as string[] : []; onChange(key, checked ? [...previous, option] : previous.filter(item => item !== option));}} label={option} />)}</div>
                    : <input {...control} className="ib-input" type="text" value={String(answers[key] ?? "")} onChange={e => onChange(key, e.target.value)} />}
                {block.sensitive && !!retention && retention.days > 0 && <small className="ib-field__hint">{tPlural(retention.afterAcceptance ? "forms.sensitiveRetentionAfterAcceptance" : "forms.sensitiveRetention", retention.days)}</small>}
            </FormQuestion>;
        }
        if (block.type === "section") return <h3 key={block.id}>{block.label}</h3>;
        if (block.type === "text") return <div className="event-join-markdown" key={block.id}><EventRichTextView value={block.richText} /></div>;
        if (block.type === "divider") return <hr key={block.id} />;
        return null;
    })}</>;
}
