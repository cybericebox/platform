"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useRef, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {FORM_STATE_CONFLICT, getOwnEventForm, submitEventForm, type EventFormAnswers, type PendingEventForm} from "@/api/participantEventForms";
import {ManageApiError} from "@/api/manage";
import {isFileAnswer, uploadSelfFormAnswerFile} from "@/api/answerFiles";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {AnswerFileInput} from "@/components/event/AnswerFileInput";
import {EventRichTextView} from "@/components/event/content/EventRichTextView";
import {isFormField, dateModeOf} from "@/components/event/manage/participantFormEditor";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {EventButton} from "@/components/ui/EventButton";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {FormQuestion, QuestionSelect, focusFirstInvalid, questionControlProps} from "@/components/event/FormQuestion";
import {DateAnswerInput} from "@/components/event/DateAnswerInput";
import { tPlural } from "@/i18n/t";

function visible(condition: {fieldKey: string; operator: string; value: string | number | boolean} | undefined, answers: EventFormAnswers): boolean {
    if (!condition) return true;
    const answer = answers[condition.fieldKey];
    if (answer === undefined) return false;
    const equals = String(answer) === String(condition.value);
    return condition.operator === "equals" ? equals : !equals;
}

function present(value: EventFormAnswers[string] | undefined): boolean {
    return value !== undefined && value !== "" && (!Array.isArray(value) || value.length > 0);
}

// One delivered form: its questions (or the line that it waits for the organiser), the organiser's words when it came back,
// the send. Used by the forms page and by the window of a requirement; `onSent` runs after a send that went through.
export function RequirementForm({eventID, event, item, onSent, hideTitle = false, focusFirst = false}: {eventID: string; event: PublicEventInfo; item: PendingEventForm; onSent?: () => void; hideTitle?: boolean; focusFirst?: boolean}) {
    const t = useT()
    const queryClient = useQueryClient();
    const selected = item;
    const activeID = item.Form.ID;
    const [drafts, setDrafts] = useSessionDraftState<Record<string, EventFormAnswers>>("form-answers", {});
    const [working, setWorking] = useState(false);
    const [error, setError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const formRef = useRef<HTMLFormElement>(null);
    const form = useQuery({queryKey: ["event-own-form", eventID, activeID], queryFn: () => getOwnEventForm(eventID, activeID), retry: false});
    // A window opens with the focus on its first field, not on the close button.
    const ready = !!form.data && selected.State !== "submitted";
    useEffect(() => {
        if (!focusFirst || !ready) return;
        const id = requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("input:not([type=hidden]):not([type=file]), textarea, select, [role=combobox]")?.focus());
        return () => cancelAnimationFrame(id);
    }, [focusFirst, ready]);
    const answers = drafts[activeID] ?? {};
    function update(key: string, value: EventFormAnswers[string]) {setDrafts(current => ({...current, [activeID]: {...current[activeID], [key]: value}}));}

    async function submit() {
        if (!form.data || working) return;
        const values: EventFormAnswers = {};
        const errors: Record<string, string> = {};
        for (const block of form.data.Document.blocks) {
            if (!isFormField(block) || !visible(block.condition, values)) continue;
            const value = answers[block.key];
            if (block.required && !present(value)) errors[block.key] = t("forms.field.requiredMissing", {label: block.label});
            if (present(value)) values[block.key] = value!;
        }
        if (Object.keys(errors).length) {setError(""); setFieldErrors(errors); requestAnimationFrame(() => focusFirstInvalid(formRef.current)); return;}
        setWorking(true); setError(""); setFieldErrors({});
        try {
            await submitEventForm(eventID, selected.Form.ID, selected.FormVersionID, values);
            // The last blocking form may have opened the board: refetch it too.
            await Promise.all([queryClient.invalidateQueries({queryKey: ["event-pending-forms", eventID]}), queryClient.invalidateQueries({queryKey: ["event-own-challenges", eventID]})]);
            setDrafts(current => {if (current[selected.Form.ID] !== answers) return current; const next = {...current}; delete next[selected.Form.ID]; return next;});
            toast.success(t("forms.submitted"));
            onSent?.();
        } catch (failure) {
            if (failure instanceof ManageApiError && failure.code === FORM_STATE_CONFLICT) {
                setError(t("forms.alreadySent"));
                void queryClient.invalidateQueries({queryKey: ["event-pending-forms", eventID]});
            } else setError(t("forms.submitFailed"));
        }
        finally {setWorking(false);}
    }

    return <>
        {form.isPending ? <EventLoading event={event} label={t("forms.questions.loading")} /> : form.isError ? <EventLoadError message={t("forms.questions.failed")} error={form.error} onRetry={() => void form.refetch()} /> : <>{!hideTitle && <div className="event-forms-page__detail-head"><h2>{form.data.Title}</h2></div>}{selected.State === "returned" && selected.ReturnReason && <p className="event-forms-page__returned" role="note"><b>{t("forms.returnedBy")}</b> {selected.ReturnReason}</p>}{selected.State === "submitted" ? <div className="event-forms-page__waits"><b>{t("forms.waits.title")}</b><p>{t("forms.waits.body")}</p></div> : <form ref={formRef} className="event-join-form" noValidate onSubmit={event => {event.preventDefault(); void submit();}}>{form.data.Document.blocks.map(block => {
                if (isFormField(block)) {
                    if (!visible(block.condition, answers)) return null;
                    const key = block.key;
                    const fieldID = `form-${selected.Form.ID}-${block.id}`;
                    const error = fieldErrors[key];
                    const control = questionControlProps(fieldID, !!block.required, block.help || undefined, error);
                    return <FormQuestion key={block.id} id={fieldID} label={block.label} required={!!block.required} help={block.help || undefined} error={error} group={["multi_select", "checkbox", "date", "file"].includes(block.input)}>
                        {block.input === "file" ? <AnswerFileInput id={fieldID} field={block} value={isFileAnswer(answers[key]) ? answers[key] : undefined} upload={file => uploadSelfFormAnswerFile(selected.Form.ID, key, file)} onChange={value => {if (!activeID) return; setDrafts(current => {const next = {...current[activeID]}; if (value) next[key] = value; else delete next[key]; return {...current, [activeID]: next};});}} />
                            : block.input === "long_text" ? <textarea {...control} className="ib-input event-form-textarea" rows={4} value={String(answers[key] ?? "")} onChange={e => update(key, e.target.value)} />
                            : block.input === "number" ? <input {...control} className="ib-input" type="number" value={typeof answers[key] === "number" ? answers[key] as number : ""} onChange={e => update(key, e.target.value === "" ? "" : Number(e.target.value))} />
                            : block.input === "date" ? <DateAnswerInput id={fieldID} mode={dateModeOf(block)} value={typeof answers[key] === "string" ? answers[key] as string : ""} onChange={value => update(key, value)} ariaLabel={block.label} />
                            : block.input === "checkbox" ? <EventCheckbox className="event-join-choice" id={fieldID} checked={answers[key] === true} onCheckedChange={checked => update(key, checked)} label={t("common.yes")} />
                            : block.input === "select" ? <QuestionSelect {...control} value={String(answers[key] ?? "")} onChange={value => update(key, value)} options={block.options ?? []} />
                            : block.input === "multi_select" ? <div className="event-join-options" id={fieldID}>{(block.options ?? []).map(option => <EventCheckbox className="event-join-choice" key={option} checked={Array.isArray(answers[key]) && (answers[key] as string[]).includes(option)} onCheckedChange={checked => {const previous = Array.isArray(answers[key]) ? answers[key] as string[] : []; update(key, checked ? [...previous, option] : previous.filter(item => item !== option));}} label={option} />)}</div>
                            : <input {...control} className="ib-input" type="text" value={String(answers[key] ?? "")} onChange={e => update(key, e.target.value)} />}
                        {block.sensitive && form.data.SensitiveRetentionDays > 0 && <small className="ib-field__hint">{tPlural(form.data.SensitiveAfterAcceptance ? "forms.sensitiveRetentionAfterAcceptance" : "forms.sensitiveRetention", form.data.SensitiveRetentionDays)}</small>}
                    </FormQuestion>;
                }
                if (block.type === "section") return <h3 key={block.id}>{block.label}</h3>;
                if (block.type === "text") return <div className="event-join-markdown" key={block.id}><EventRichTextView value={block.richText} /></div>;
                if (block.type === "divider") return <hr key={block.id} />;
                return null;
            })}{error && <p className="ib-form__error" role="alert">{error}</p>}<EventButton className="ib-btn ib-btn--primary" type="submit" busy={working} busyLabel={t("common.busy.sending")}>{t("forms.send")}</EventButton></form>}</>}
    </>;
}
