"use client";

import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {notFound} from "next/navigation";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import {EVENT_FORMS_ENABLED} from "@/utils/features";
import {useRef, useState, useSyncExternalStore} from "react";
import Link from "next/link";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {EventRichTextView} from "@/components/event/content/EventRichTextView";
import {toast} from "react-hot-toast";
import {Lock} from "lucide-react";
import {FORM_STATE_CONFLICT, getOwnEventForm, getPendingEventForms, submitEventForm, type EventFormAnswers, type PendingEventForm} from "@/api/participantEventForms";
import {ManageApiError} from "@/api/manage";
import {isFileAnswer, uploadSelfFormAnswerFile} from "@/api/answerFiles";
import {AnswerFileInput} from "@/components/event/AnswerFileInput";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {isFormField} from "@/components/event/manage/participantFormEditor";
import {t, tPlural} from "@/i18n/t";
import {EventLoading} from "@/components/event/EventLoading";
import {EventButton} from "@/components/ui/EventButton";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {FormQuestion, QuestionSelect, focusFirstInvalid, questionControlProps} from "@/components/event/FormQuestion";
import {DateAnswerInput} from "@/components/event/DateAnswerInput";
import {dateModeOf} from "@/components/event/manage/participantFormEditor";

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

// «Сьогодні до 18:00», «Завтра до 18:00»; a later day is the date alone.
function deadlineText(iso: string): string {
    const date = new Date(iso), now = new Date();
    const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
    const gap = Math.round((day(date) - day(now)) / 86_400_000);
    const time = date.toLocaleTimeString("uk-UA", {hour: "2-digit", minute: "2-digit", hour12: false});
    if (gap === 0) return t("forms.deadlineToday", {time});
    if (gap === 1) return t("forms.deadlineTomorrow", {time});
    return t("forms.deadline", {date: date.toLocaleDateString("uk-UA", {day: "numeric", month: "long"})});
}

function usePhone(): boolean {
    return useSyncExternalStore(
        notify => { if (typeof matchMedia === "undefined") return () => {}; const query = matchMedia("(max-width:720px)"); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify); },
        () => typeof matchMedia !== "undefined" && matchMedia("(max-width:720px)").matches,
        () => false);
}

// The one line under a form in the list: only what departs from the normal (waits, returned, late, holds access back).
function StateLine({item}: {item: PendingEventForm}) {
    const parts: string[] = [];
    if (item.State === "submitted") parts.push(t("forms.state.submitted"));
    else if (item.State === "returned") parts.push(t("forms.state.returned"));
    else parts.push(item.Form.Required ? t("forms.required") : t("forms.optional"));
    if (item.Overdue) parts.push(t("forms.state.overdue"));
    else if (item.DeadlineAt && item.State !== "submitted") parts.push(deadlineText(item.DeadlineAt));
    return <span className="event-forms-page__stateline">{item.BlocksNow && <Lock className="event-forms-page__lock" size={14} aria-label={t("forms.blocksNow")} />}{parts.join(" · ")}</span>;
}

function FormsPage() {
    const context = useParticipantContext();
    const eventID = context?.event.EventID ?? "";
    const queryClient = useQueryClient();
    const pending = useQuery({queryKey: ["event-pending-forms", eventID], queryFn: () => getPendingEventForms(eventID), enabled: !!eventID, retry: false});
    const [selectedID, setSelectedID] = useSessionDraftState<string | null>("form-selection", null, {dirty: () => false});
    const [drafts, setDrafts] = useSessionDraftState<Record<string, EventFormAnswers>>("form-answers", {});
    const [working, setWorking] = useState(false);
    const [error, setError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const formRef = useRef<HTMLFormElement>(null);
    const phone = usePhone();
    const list = pending.data ?? [];
    // The first form that needs an answer opens at once; on a phone the list comes first (a single form opens too).
    const autoID = phone ? (list.length === 1 ? list[0].Form.ID : null) : (list.find(item => item.State !== "submitted") ?? list[0])?.Form.ID ?? null;
    const activeID = list.some(item => item.Form.ID === selectedID) ? selectedID : autoID;
    const selected = list.find(item => item.Form.ID === activeID);
    const form = useQuery({queryKey: ["event-own-form", eventID, activeID], queryFn: () => getOwnEventForm(eventID, activeID!), enabled: !!eventID && !!selected, retry: false});
    const answers = activeID ? drafts[activeID] ?? {} : {};
    function update(key: string, value: EventFormAnswers[string]) {if (activeID) setDrafts(current => ({...current, [activeID]: {...current[activeID], [key]: value}}));}

    async function submit() {
        if (!selected || !form.data || working) return;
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
            setSelectedID(null);
            toast.success(t("forms.submitted"));
        } catch (failure) {
            if (failure instanceof ManageApiError && failure.code === FORM_STATE_CONFLICT) {
                setError(t("forms.alreadySent"));
                void queryClient.invalidateQueries({queryKey: ["event-pending-forms", eventID]});
            } else setError(t("forms.submitFailed"));
        }
        finally {setWorking(false);}
    }

    if (!context) return <div className="event-forms-page"><header><h1>{t("forms.title")}</h1></header><EmptyState message={t("forms.participantsOnly")} action={<Link className="ib-btn ib-btn--primary" href="/join">{t("forms.toJoin")}</Link>} /></div>;
    return <div className="event-forms-page"><header><h1>{t("forms.pageTitle")}</h1></header>
        {pending.isPending ? <EventLoading event={context.event} label={t("forms.loading")} /> : pending.isError ? <EventLoadError message={t("forms.loadFailed")} error={pending.error} onRetry={() => void pending.refetch()} /> : pending.data.length === 0 ? <EmptyState message={t("forms.emptyMessage")} /> : <div className="event-forms-page__layout">{(!phone || !selected) && <section className="event-forms-page__list" aria-label={t("forms.pageTitle")}>{pending.data.map(item => <button aria-current={activeID === item.Form.ID || undefined} className={`event-forms-page__item${activeID === item.Form.ID ? " is-selected" : ""}`} type="button" key={item.Form.ID} onClick={() => {setSelectedID(item.Form.ID); setError(""); setFieldErrors({});}}><strong>{item.Form.Title}</strong><StateLine item={item} /></button>)}</section>}
            {selected && <section className="event-forms-page__detail" aria-label={t("forms.answer")}>{phone && list.length > 1 && <button type="button" className="event-forms-page__back" onClick={() => {setSelectedID(null); setError(""); setFieldErrors({});}}>{t("forms.backToList")}</button>}{form.isPending ? <EventLoading event={context.event} label={t("forms.questions.loading")} /> : form.isError ? <EventLoadError message={t("forms.questions.failed")} error={form.error} onRetry={() => void form.refetch()} /> : <><div className="event-forms-page__detail-head"><h2>{form.data.Title}</h2></div>{selected.State === "returned" && selected.ReturnReason && <p className="event-forms-page__returned" role="note"><b>{t("forms.returnedBy")}</b> {selected.ReturnReason}</p>}{selected.State === "submitted" ? <div className="event-forms-page__waits"><b>{t("forms.waits.title")}</b><p>{t("forms.waits.body")}</p></div> : <form ref={formRef} className="event-join-form" noValidate onSubmit={event => {event.preventDefault(); void submit();}}>{form.data.Document.blocks.map(block => {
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
                        {block.sensitive && form.data.SensitiveRetentionDays > 0 && <small className="ib-field__hint">{tPlural("forms.sensitiveRetention", form.data.SensitiveRetentionDays)}</small>}
                    </FormQuestion>;
                }
                if (block.type === "section") return <h3 key={block.id}>{block.label}</h3>;
                if (block.type === "text") return <div className="event-join-markdown" key={block.id}><EventRichTextView value={block.richText} /></div>;
                if (block.type === "divider") return <hr key={block.id} />;
                return null;
            })}{error && <p className="ib-form__error" role="alert">{error}</p>}<EventButton className="ib-btn ib-btn--primary" type="submit" busy={working} busyLabel={t("common.busy.sending")}>{t("forms.send")}</EventButton></form>}</>}</section>}</div>}
    </div>;
}

export default function Page() {
    if (!EVENT_FORMS_ENABLED) notFound();
    return <FormsPage />;
}
