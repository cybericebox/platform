"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useRef, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {FORM_STATE_CONFLICT, getOwnEventForm, submitEventForm, type EventFormAnswers, type PendingEventForm} from "@/api/participantEventForms";
import {ManageApiError} from "@/api/manage";
import {uploadSelfFormAnswerFile} from "@/api/answerFiles";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {isFormField} from "@/components/event/manage/participantFormEditor";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {EventButton} from "@/components/ui/EventButton";
import {focusFirstInvalid} from "@/components/event/FormQuestion";
import {answerError} from "@/components/event/answerCheck";
import {serverFieldErrors} from "@/components/event/answerErrors";
import {RequirementQuestions, visible} from "./RequirementQuestions";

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
    function update(key: string, value: EventFormAnswers[string] | undefined) {
        setDrafts(current => {const next = {...current[activeID]}; if (value === undefined) delete next[key]; else next[key] = value; return {...current, [activeID]: next};});
    }

    async function submit() {
        if (!form.data || working) return;
        const values: EventFormAnswers = {};
        const errors: Record<string, string> = {};
        for (const block of form.data.Document.blocks) {
            if (!isFormField(block) || !visible(block.condition, values)) continue;
            const value = answers[block.key];
            if (block.required && !present(value)) errors[block.key] = t("forms.field.requiredMissing", {label: block.label});
            if (present(value)) values[block.key] = value!;
            const failed = answerError(block, value);
            if (failed) errors[block.key] = failed;
        }
        if (Object.keys(errors).length) {setError(""); setFieldErrors(errors); requestAnimationFrame(() => focusFirstInvalid(formRef.current)); return;}
        setWorking(true); setError(""); setFieldErrors({});
        try {
            await submitEventForm(eventID, selected.Form.ID, selected.FormVersionID, values);
            // The last blocking form may have opened the board: refetch it too.
            await Promise.all([queryClient.invalidateQueries({queryKey: ["event-pending-forms", eventID]}), queryClient.resetQueries({queryKey: ["event-own-challenges", eventID]}), queryClient.invalidateQueries({queryKey: ["event-participant-info", eventID]})]);
            setDrafts(current => {if (current[selected.Form.ID] !== answers) return current; const next = {...current}; delete next[selected.Form.ID]; return next;});
            toast.success(t("forms.submitted"));
            onSent?.();
        } catch (failure) {
            const refused = serverFieldErrors(form.data.Document.blocks, values, failure);
            if (refused) {setFieldErrors(refused); requestAnimationFrame(() => focusFirstInvalid(formRef.current));}
            else if (failure instanceof ManageApiError && failure.code === FORM_STATE_CONFLICT) {
                setError(t("forms.alreadySent"));
                void queryClient.invalidateQueries({queryKey: ["event-pending-forms", eventID]});
            } else setError(t("forms.submitFailed"));
        }
        finally {setWorking(false);}
    }

    return <>
        {form.isPending ? <EventLoading event={event} label={t("forms.questions.loading")} /> : form.isError ? <EventLoadError message={t("forms.questions.failed")} error={form.error} onRetry={() => void form.refetch()} /> : <>{!hideTitle && <div className="event-forms-page__detail-head"><h2>{form.data.Title}</h2></div>}{selected.State === "returned" && selected.ReturnReason && <p className="event-forms-page__returned" role="note"><b>{t("forms.returnedBy")}</b> {selected.ReturnReason}</p>}{selected.State === "submitted" ? <div className="event-forms-page__waits"><b>{t("forms.waits.title")}</b><p>{t("forms.waits.body")}</p></div> : <form method="post" ref={formRef} className="event-join-form" noValidate onSubmit={event => {event.preventDefault(); void submit();}}><RequirementQuestions blocks={form.data.Document.blocks} idPrefix={`form-${selected.Form.ID}`} answers={answers} errors={fieldErrors} onChange={update} upload={(key, file) => uploadSelfFormAnswerFile(selected.Form.ID, key, file)}
                retention={{days: form.data.SensitiveRetentionDays, afterAcceptance: form.data.SensitiveAfterAcceptance}} />{error && <p className="ib-form__error" role="alert">{error}</p>}<EventButton className="ib-btn ib-btn--primary" type="submit" busy={working} busyLabel={t("common.busy.sending")}>{t("forms.send")}</EventButton></form>}</>}
    </>;
}
