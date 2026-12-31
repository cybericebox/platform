"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import { useT } from "@/i18n/useT"
import {useState, type FormEvent} from "react";
import {useQuery} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {apiErrorText, ApiErrorCode} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {createFormRule} from "@/api/manageRequirements";
import {getManageParticipantForm} from "@/api/manageParticipantForm";
import {TasksClosingConfirm} from "../tasksClosing";
import {chosenGates, type AnswerConditionInput, type AnswerOp, type AudienceKind, type Gate, type Presentation, type ReviewMode, type RuleInput, type Subject, type Trigger} from "@/api/requirements";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {formFields} from "@/components/event/manage/listColumns";
import {isoOf} from "@/components/event/manage/stagesModel";
import {EventButton} from "@/components/ui/EventButton";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventDateTimePicker} from "@/components/ui/EventDateTimePicker";
import {EventSelect} from "@/components/ui/EventSelect";
import {audienceReady} from "./requirementsModel";
import {ruleRefusal, signalTriggers, triggersFor, type RuleSlot} from "./ruleTriggers";

// What the organiser can pick here; the audiences of named users and teams come with their pickers. The triggers come from the event (triggersFor).
const audienceOptions: AudienceKind[] = ["all_participants", "all_captains", "participants_without_team", "teams_below_size", "by_answer"];
const presentationOptions: Presentation[] = ["task", "banner", "modal"];
const opOptions: AnswerOp[] = ["equals", "not_equals", "present", "any"];

// “New rule” of a requirement: when it appears, for whom, what it holds back, who checks it and until when.
export function RuleDialog({eventID, formID, running, teamEvent, registrationMode, onClose, onCreated}: {eventID: string; formID: string; running: boolean; teamEvent: boolean; registrationMode: number; onClose: () => void; onCreated: () => Promise<void> | void}) {
    const t = useT()
    const [trigger, setTrigger] = useState<Trigger>("manual");
    const [at, setAt] = useState("");
    const [kind, setKind] = useState<AudienceKind>("all_participants");
    const [belowSize, setBelowSize] = useState(2);
    const [answerKey, setAnswerKey] = useState("");
    const [op, setOp] = useState<AnswerOp>("equals");
    const [value, setValue] = useState("");
    const [values, setValues] = useState("");
    const [held, setHeld] = useState<Gate[]>([]);
    const [presentation, setPresentation] = useState<Presentation>("task");
    const [review, setReview] = useState<ReviewMode>("auto");
    const [subject, setSubject] = useState<Subject>("person");
    const [deadline, setDeadline] = useState("");
    const [afterDeadline, setAfterDeadline] = useState<"mark" | "block">("mark");
    const [remind, setRemind] = useState(false);
    const [future, setFuture] = useState(true);
    const [existing, setExisting] = useState(true);
    const [refused, setRefused] = useState<Partial<Record<RuleSlot, string>>>({});
    const [touched, setTouched] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    // The registration question the audience reads: never a sensitive one (the server refuses it).
    const registration = useQuery({queryKey: ["event-management-participant-form", eventID], queryFn: () => getManageParticipantForm(eventID), refetchOnWindowFocus: false, enabled: kind === "by_answer"});
    const questions = formFields(registration.data?.Document.blocks).filter(field => !field.staffOnly && !(field as {sensitive?: boolean}).sensitive);
    const question = questions.find(field => field.key === answerKey);

    const signal = signalTriggers.includes(trigger);
    const triggerOptions = triggersFor(registrationMode);
    // A refusal belongs to the value it refused: it goes away when that field changes.
    const forget = (slot: RuleSlot) => setRefused(current => current[slot] ? {...current, [slot]: undefined} : current);
    const changeAt = (next: string) => {setAt(next); forget("at");};
    const changeDeadline = (next: string) => {setDeadline(next); forget("deadline");};
    const changeTrigger = (next: Trigger) => {setTrigger(next); forget("at");};
    const audienceChange = <T,>(set: (value: T) => void) => (next: T) => {set(next); forget("audience");};
    const atMissing = trigger === "at_time" && !isoOf(at);
    const deadlineMissing = afterDeadline === "block" && !isoOf(deadline);
    const audienceOk = audienceReady(kind, belowSize, answerKey, op, value, values);
    const valid = !atMissing && !deadlineMissing && audienceOk;

    function rule(): RuleInput {
        const audience: RuleInput["Audience"] = {kind};
        if (kind === "teams_below_size") audience.below_size = belowSize;
        if (kind === "by_answer") {
            const answer: AnswerConditionInput = {key: answerKey, op};
            if (op === "equals" || op === "not_equals") answer.value = question?.input === "checkbox" ? value === "true" : value.trim();
            if (op === "any") answer.values = values.split(",").map(item => item.trim()).filter(Boolean);
            audience.answer = answer;
        }
        return {
            Trigger: trigger, Audience: audience, // A window or a banner can be closed: what the form blocks stays blocked by the server.
            Presentation: presentation, Dismissible: true, Gates: held, Review: review, Subject: subject, AfterDeadline: afterDeadline, ...(deadline && remind ? {Remind: true} : {}),
            ...(trigger === "at_time" ? {At: isoOf(at)} : {}), ...(deadline ? {Deadline: isoOf(deadline)} : {}),
        };
    }

    // A rule that holds the tasks while people are at them is confirmed first.
    const [asking, setAsking] = useState(false);
    async function submit(event: FormEvent) {
        event.preventDefault();
        setTouched(true);
        if (!valid || saving) return;
        if (running && held.includes("challenge.view")) { setAsking(true); return; }
        await create();
    }

    async function create() {
        setAsking(false);
        setSaving(true);
        setError("");
        setRefused({});
        try {
            await createFormRule(eventID, formID, {Rule: rule(), IncludeFuture: signal || future, Enabled: true, ...(signal ? {ForExisting: existing} : {})});
            toast.success(t("manage.requirements.rule.created"));
            await onCreated();
            onClose();
        } catch (failure) {
            // A refused rule names its field and the reason: the text goes beside that field; an unknown reason is the text of the form.
            const refusal = failure instanceof ManageApiError && failure.code === ApiErrorCode.EventFormRuleInvalid ? ruleRefusal(failure.context) : null;
            if (refusal) setRefused({[refusal.slot]: t(refusal.key)});
            else setError(apiErrorText(failure, t("manage.requirements.rule.createFailed")));
        }
        finally {setSaving(false);}
    }

    const select = <T extends string>(label: string, current: T, options: T[], onChange: (value: T) => void, text: (value: T) => string, refusedBy: string | false = false) =>
        <div className="event-manage-field"><span className="event-manage-field__label">{label}</span>
            <EventSelect ariaLabel={label} value={current} options={options.map(option => ({value: option, label: text(option)}))} onValueChange={next => onChange(next as T)} invalid={!!refusedBy} describedBy={refusedBy || undefined} /></div>;
    const radio = <T extends string>(name: string, label: string, current: T, options: T[], onChange: (value: T) => void, text: (value: T) => string) =>
        <div className="event-manage-field"><span className="event-manage-field__label">{label}</span>
            <div className="requirements-choice" role="radiogroup" aria-label={label}>
                {options.map(option => <label key={option}><input type="radio" name={name} checked={current === option} onChange={() => onChange(option)} /><span>{text(option)}</span></label>)}
            </div></div>;

    return <ManageDialog open onOpenChange={next => {if (!next && !saving) onClose();}} title={t("manage.requirements.rule.new")} size="md" onSubmit={event => void submit(event)}
        footer={<>
            <button type="button" className="ib-btn" onClick={onClose} disabled={saving}>{t("common.cancel")}</button>
            <EventButton type="submit" className="ib-btn ib-btn--primary" busy={saving} busyLabel={t("common.busy.adding")}>{t("manage.requirements.rule.add")}</EventButton>
        </>}>
        <div className="requirements-form">
            {select(t("manage.requirements.rule.when"), trigger, triggerOptions, changeTrigger, option => t(`manage.requirements.trigger.${option}`))}
            {trigger === "at_time" && <div className="event-manage-field"><label htmlFor="rule-at">{t("manage.requirements.rule.at")}</label>
                <EventDateTimePicker id="rule-at" ariaLabel={t("manage.requirements.rule.at")} value={at} onChange={changeAt} disabled={saving} aria-invalid={(touched && atMissing) || !!refused.at || undefined} aria-describedby={(touched && atMissing) || refused.at ? "rule-at-error" : undefined} />
                {((touched && atMissing) || refused.at) && <p id="rule-at-error" className="event-manage-validation" role="alert">{refused.at ?? t("manage.requirements.rule.atRequired")}</p>}</div>}
            {select(t("manage.requirements.rule.who"), kind, audienceOptions, audienceChange(setKind), option => t(`manage.requirements.audience.${option}`), !!refused.audience && "rule-audience-error")}
            {refused.audience && <p id="rule-audience-error" className="event-manage-validation" role="alert">{refused.audience}</p>}
            {kind === "teams_below_size" && <div className="event-manage-field"><label htmlFor="rule-below">{t("manage.requirements.rule.belowSize")}</label>
                <PlainNumberField id="rule-below" className="event-manage-input requirements-narrow" min={1} step={1} value={Number.isFinite(belowSize) ? belowSize : ""} onChange={event => audienceChange(setBelowSize)(event.target.value === "" ? Number.NaN : Number(event.target.value))}
                    aria-invalid={(touched && !audienceOk) || undefined} aria-describedby={touched && !audienceOk ? "rule-below-error" : undefined} />
                {touched && !audienceOk && <p id="rule-below-error" className="event-manage-validation" role="alert">{t("manage.requirements.rule.belowSizeInvalid")}</p>}</div>}
            {kind === "by_answer" && <div className="requirements-answer">
                <div className="event-manage-field"><span className="event-manage-field__label">{t("manage.requirements.rule.question")}</span>
                    <EventSelect ariaLabel={t("manage.requirements.rule.question")} value={answerKey} placeholder={t("manage.requirements.rule.chooseQuestion")} options={questions.map(field => ({value: field.key, label: field.label || field.key}))} onValueChange={next => {setAnswerKey(next); setValue(""); forget("audience");}} disabled={registration.isPending} />
                    {touched && !answerKey && <p className="event-manage-validation" role="alert">{t("manage.requirements.rule.questionRequired")}</p>}</div>
                {select(t("manage.requirements.rule.op"), op, opOptions, audienceChange(setOp), option => t(`manage.requirements.op.${option}`))}
                {(op === "equals" || op === "not_equals") && (question?.input === "checkbox"
                    ? select(t("manage.requirements.rule.value"), value === "true" ? "true" : "false", ["true", "false"], audienceChange(setValue), option => t(option === "true" ? "common.yes" : "common.no"))
                    : <div className="event-manage-field"><label htmlFor="rule-value">{t("manage.requirements.rule.value")}</label>
                        <input id="rule-value" className="event-manage-input" value={value} onChange={event => audienceChange(setValue)(event.target.value)} aria-invalid={(touched && !audienceOk) || undefined} />
                        {touched && !audienceOk && <p className="event-manage-validation" role="alert">{t("manage.requirements.rule.valueRequired")}</p>}</div>)}
                {op === "any" && <div className="event-manage-field"><label htmlFor="rule-values">{t("manage.requirements.rule.values")}</label>
                    <input id="rule-values" className="event-manage-input" value={values} onChange={event => audienceChange(setValues)(event.target.value)} aria-invalid={(touched && !audienceOk) || undefined} />
                    {touched && !audienceOk && <p className="event-manage-validation" role="alert">{t("manage.requirements.rule.valueRequired")}</p>}</div>}
            </div>}
            {teamEvent && radio("rule-subject", t("manage.requirements.rule.subject"), subject, ["person", "team"] as Subject[], setSubject, option => t(`manage.requirements.subject.${option}`))}
            {select(t("manage.requirements.rule.show"), presentation, presentationOptions, setPresentation, option => t(`manage.requirements.presentation.${option}`))}
            <div className="event-manage-field"><span className="event-manage-field__label">{t("manage.requirements.rule.holds")}</span>
                <div className="requirements-gates">{chosenGates.map(gate => <EventCheckbox key={gate} checked={held.includes(gate)} label={t(`manage.requirements.gate.${gate}`)} onCheckedChange={on => setHeld(current => on ? [...current, gate] : current.filter(item => item !== gate))} />)}</div>
                {held.length > 0 && running && <p className="requirements-note">{t("manage.requirements.rule.holdsRunning")}</p>}</div>
            {radio("rule-review", t("manage.requirements.rule.review"), review, ["auto", "organiser"] as ReviewMode[], setReview, option => t(`manage.requirements.review.${option}`))}
            <div className="event-manage-field"><label htmlFor="rule-deadline">{t("manage.requirements.rule.deadline")} <small className="requirements-optional">({t("manage.requirements.rule.optional")})</small></label>
                <EventDateTimePicker id="rule-deadline" ariaLabel={t("manage.requirements.rule.deadline")} value={deadline} onChange={changeDeadline} disabled={saving} aria-invalid={(touched && deadlineMissing) || !!refused.deadline || undefined} aria-describedby={(touched && deadlineMissing) || refused.deadline ? "rule-deadline-error" : undefined} />
                {((touched && deadlineMissing) || refused.deadline) && <p id="rule-deadline-error" className="event-manage-validation" role="alert">{refused.deadline ?? t("manage.requirements.rule.deadlineRequired")}</p>}</div>
            {deadline && radio("rule-after", t("manage.requirements.rule.after"), afterDeadline, ["mark", "block"] as ("mark" | "block")[], setAfterDeadline, option => t(`manage.requirements.after.${option}`))}
            {deadline && <EventCheckbox checked={remind} onCheckedChange={setRemind} label={t("manage.requirements.rule.remind")} />}
            {/* A signal trigger always reaches the people who come later; what is asked is only about those who are already there. */}
            {signal
                ? <EventCheckbox checked={existing} onCheckedChange={setExisting} label={t(`manage.requirements.rule.existing.${trigger}`)} />
                : <EventCheckbox checked={future} onCheckedChange={setFuture} label={t("manage.requirements.rule.future")} />}
            {error && <p className="event-manage-validation" role="alert">{error}</p>}
        </div>
        <TasksClosingConfirm open={asking} reason="form" onCancel={() => setAsking(false)} onConfirm={() => void create()} />
    </ManageDialog>;
}
