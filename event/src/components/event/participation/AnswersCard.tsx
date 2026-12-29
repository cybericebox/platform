"use client";

import { useT } from "@/i18n/useT"
import {useParticipantPreview, previewAnswerFile} from "../ParticipantPreview";
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, useEffect} from "react";
import {CircleHelp, Lock, Pencil} from "lucide-react";
import {IconAction} from "./IconAction";
import type {FormField, ParticipantForm} from "@/api/manageParticipantForm";
import type {ParticipantAnswer, ParticipantAnswers} from "@/api/participantForm";
import {isFileAnswer, uploadSelfAnswerFile, type AnswerFile} from "@/api/answerFiles";
import {AnswerFileInput} from "@/components/event/AnswerFileInput";
import {DateAnswerInput} from "@/components/event/DateAnswerInput";
import {EventRichTextView} from "@/components/event/content/EventRichTextView";
import {visibleFieldKeys} from "@/components/event/formVisibility";
import {dateModeOf, isFormField} from "@/components/event/manage/participantFormEditor";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventButton} from "@/components/ui/EventButton";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {AnswerChoices} from "@/components/event/AnswerChoices";
import {checkErrors, serverFieldErrors, useAnswerErrors} from "@/components/event/answerErrors";
import {answerGroups, hasChangeable, isChangeable, isDirty, isEmptyAnswer, missingRequired} from "./answersModel";
import {Card} from "./participationBlocks";
import {AnswerValue} from "./participationParts";

const asText = (value: ParticipantAnswer | undefined) => typeof value === "string" || typeof value === "number" ? String(value) : "";

function Control({field, id, value, onChange, disabled, upload, invalid}: {field: FormField; id: string; value: ParticipantAnswer | undefined; onChange: (value: ParticipantAnswer) => void; disabled: boolean; upload: (key: string, file: File) => Promise<AnswerFile>; invalid?: boolean}) {
    const t = useT()
    const aria = {"aria-invalid": invalid || undefined, "aria-describedby": invalid ? `${id}-error` : undefined};
    if (field.look) return <AnswerChoices field={field} id={id} value={value} onChange={onChange} disabled={disabled} invalid={invalid} describedBy={aria["aria-describedby"]} />;
    switch (field.input) {
        case "file": return <AnswerFileInput id={id} field={field} value={isFileAnswer(value) ? value : undefined} upload={file => upload(field.key, file)} onChange={next => onChange(next ?? "")} disabled={disabled} />;
        case "date": return <DateAnswerInput id={id} mode={dateModeOf(field)} value={typeof value === "string" ? value : ""} onChange={onChange} ariaLabel={field.label} disabled={disabled} />;
        case "long_text": return <textarea {...aria} id={id} className="event-manage-input" rows={4} value={asText(value)} onChange={event => onChange(event.target.value)} disabled={disabled} />;
        case "number": return <input {...aria} id={id} className="event-manage-input" type="number" value={asText(value)} onChange={event => onChange(event.target.value === "" ? "" : Number(event.target.value))} disabled={disabled} />;
        case "checkbox": return <EventCheckbox id={id} checked={value === true} onCheckedChange={onChange} disabled={disabled} label={t("common.yes")} />;
        case "select": return <EventSelect value={asText(value)} ariaLabel={field.label} disabled={disabled} onValueChange={onChange}
            options={[{value: "", label: t("common.chooseOption")}, ...(field.options ?? []).map(option => ({value: option, label: option}))]} />;
        case "multi_select": {
            const current = Array.isArray(value) ? value : [];
            return <span className="event-pp-field__options" id={id}>{(field.options ?? []).map(option => <EventCheckbox key={option} checked={current.includes(option)} disabled={disabled} label={option}
                onCheckedChange={checked => onChange(checked ? [...current, option] : current.filter(item => item !== option))} />)}</span>;
        }
        default: return <input {...aria} id={id} className="event-manage-input" type="text" value={asText(value)} onChange={event => onChange(event.target.value)} disabled={disabled} />;
    }
}

const groupedInput = (input: FormField["input"]) => ["checkbox", "multi_select", "file", "date", "select"].includes(input);
// A number drawn as a scale is a group of choices too.
const grouped = (field: FormField) => field.look === "scale" || groupedInput(field.input);

function AnswersForm({form, saved, fillable, erased, scope, error, onCancel, onSave}: {
    form: ParticipantForm; saved: ParticipantAnswers; fillable: readonly string[]; erased: readonly string[]; scope: "participant" | "team"; error: string;
    onCancel: () => void; onSave: (draft: ParticipantAnswers) => Promise<void>;
}) {
    const t = useT()
    const [edited, setEdited] = useSessionDraftState<ParticipantAnswers | null>(`participation-answers-${scope}`, null);
    const draft = edited ?? saved;
    const latestDraft = useRef(draft);
    useLayoutEffect(() => {latestDraft.current = draft;}, [draft]);
    const [busy, setBusy] = useState(false);
    const [invalid, setInvalid] = useState<string[]>([]);
    const [discard, setDiscard] = useState(false);
    const [refused, setRefused] = useState<Record<string, string>>({});
    const dirty = isDirty(form, saved, draft, fillable);
    useDraftDirty(`participation-answers-${scope}`, dirty);
    const shown = visibleFieldKeys(form.Document.blocks, draft);
    const checks = useAnswerErrors(draft, saved);
    const change = (key: string, value: ParticipantAnswer) => {
        setEdited(current => ({...(current ?? saved), [key]: value}));
        setInvalid(current => current.filter(item => item !== key));
        setRefused(current => {if (!current[key]) return current; const next = {...current}; delete next[key]; return next;});
    };
    const preview = useParticipantPreview();
    const upload = (key: string, file: File) => preview.active ? previewAnswerFile(file) : uploadSelfAnswerFile(scope, key, file);
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!dirty || busy) return;
        const missing = missingRequired(form, draft, fillable, erased);
        setInvalid(missing);
        const failing = checkErrors(form.Document.blocks, draft, saved);
        setRefused(failing);
        if (missing.length || Object.keys(failing).length) return;
        setBusy(true);
        try { await onSave(draft); if (latestDraft.current === draft) {setEdited(null); onCancel();} } catch (failure) { setRefused(serverFieldErrors(form.Document.blocks, draft, failure) ?? {}); /* the card displays the save error */ } finally { setBusy(false); }
    };
    return <form method="post" className="event-pp-form" onSubmit={event => void submit(event)} noValidate>
        {answerGroups(form).map(group => <section className="event-pp-form__group" key={group.id} aria-label={group.title ?? t("participation.form.general")}>
            {group.title && <h3>{group.title}</h3>}
            <div className="event-pp-form__grid">{group.blocks.map(block => {
                if (block.type === "text") return <div key={block.id} className="is-wide"><EventRichTextView value={block.richText} /></div>;
                if (!isFormField(block) || !shown.has(block.key)) return null;
                const id = `pp-${scope}-${block.id}`;
                const editable = isChangeable(block, fillable);
                const wide = block.input === "long_text" || block.input === "multi_select" || block.input === "file";
                const missed = invalid.includes(block.key);
                const unfit = checks.errorFor(block) ?? refused[block.key];
                const failed = missed || !!unfit;
                const gone = erased.includes(block.key) && isEmptyAnswer(draft[block.key]);
                return <div key={block.id} onBlur={checks.leave(block.key)} className={`event-pp-field${wide ? " is-wide" : ""}${failed ? " is-invalid" : ""}`} role={grouped(block) ? "group" : undefined} aria-label={grouped(block) ? block.label : undefined} aria-invalid={failed || undefined} aria-describedby={failed ? `${id}-error` : undefined}>
                    <span className="event-pp-field__label">
                        <label htmlFor={id}>{block.label}</label>
                        {block.required && <span className="event-field-required" aria-hidden="true">*</span>}
                        {block.help && <EventTooltip help content={block.help}>{tip => <button type="button" className="event-brand-help" aria-label={t("manage.fields.aboutField", {title: block.label})} aria-describedby={tip}><CircleHelp size={14} /></button>}</EventTooltip>}
                        {!editable && <EventTooltip help content={t("participation.form.locked")}>{tip => <button type="button" className="event-pp-field__lock" aria-label={t("participation.form.lockedAria", {title: block.label})} aria-describedby={tip}><Lock aria-hidden="true" /></button>}</EventTooltip>}
                    </span>
                    {editable ? <Control invalid={failed} field={block} id={id} value={draft[block.key]} onChange={value => change(block.key, value)} disabled={false} upload={upload} />
                        : <div className="event-pp-field__value" id={id}>{gone ? t("forms.erased") : <AnswerValue field={block} value={saved[block.key]} />}</div>}
                    {gone && editable && <small className="event-part__note">{t("forms.erased")}</small>}
                    {failed && <span id={`${id}-error`} className="event-pp-field__error" role="alert">{missed ? t("participation.form.required", {title: block.label}) : unfit}</span>}
                </div>;
            })}</div>
        </section>)}
        {/* A refusal that names a question stands at its field, not under the form. */}
        {error && !Object.keys(refused).length && <p className="event-pp-field__error" role="alert">{error}</p>}
        <div className="event-pp-savebar" role={dirty || busy ? "region" : undefined} aria-label={dirty || busy ? t("participation.form.saveBar") : undefined}>
            <div className="event-pp-savebar__actions">
                <button type="button" className="ib-btn" disabled={busy} onClick={() => dirty ? setDiscard(true) : onCancel()}>{t(dirty ? "common.cancel" : "participation.form.close")}</button>
                <EventButton saveDirty={dirty} type="submit" className="ib-btn ib-btn--primary" busy={busy} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>
            </div>
        </div>
        <ConfirmDialog open={discard} onCancel={() => setDiscard(false)} title={t("participation.form.discardTitle")} description={t("participation.form.discardText")}
            cancelLabel={t("participation.form.keepEditing")} confirmLabel={t("participation.form.discard")} busyLabel={t("common.busy.discarding")} tone="danger" onConfirm={() => { setEdited(null); setDiscard(false); onCancel(); }} />
    </form>;
}

// The read view of the answers: groups, labels and values; a required field still owed is marked “Fill in”.
function AnswersRead({form, answers, missing, erased}: {form: ParticipantForm; answers: ParticipantAnswers; missing: readonly string[]; erased: readonly string[]}) {
    const shown = visibleFieldKeys(form.Document.blocks, answers);
    return <dl className="event-pp-answers">{answerGroups(form).map(group => <GroupRows key={group.id} title={group.title}>
        {group.blocks.filter(isFormField).filter(field => shown.has(field.key)).map(field => <FieldRowRead key={field.key} field={field} value={answers[field.key]} owed={missing.includes(field.key)} erased={erased.includes(field.key)} />)}
    </GroupRows>)}</dl>;
}

function GroupRows({title, children}: {title: string | null; children: ReactNode}) {
    return <>{title && <h3 className="event-pp-answers__group">{title}</h3>}{children}</>;
}

function FieldRowRead({field, value, owed, erased}: {field: FormField; value: ParticipantAnswer | undefined; owed: boolean; erased: boolean}) {
    const t = useT()
    return <>
        <dt>{field.label}{field.help && <EventTooltip help content={field.help}>{tip => <button type="button" className="event-brand-help" aria-label={t("manage.fields.aboutField", {title: field.label})} aria-describedby={tip}><CircleHelp size={14} /></button>}</EventTooltip>}</dt>
        <dd>{erased && isEmptyAnswer(value) ? t("forms.erased") : owed && isEmptyAnswer(value) ? <span className="ib-tag ib-tag--warn">{t("participation.missing.badge")}</span> : <AnswerValue field={field} value={value} />}</dd>
    </>;
}

// “Questionnaire” / “Team questionnaire”: the answers read-only with “Edit”, which opens the form. `canEdit` is false for
// a member reading the team's card or once the event is over; `whyReadOnly` says why.
export function AnswersCard({title, note, lead, editLabel, form, answers, missing, erased, canEdit, whyReadOnly, scope, onSave}: {
    title: string; note?: string;
    // Rows that stand before the questionnaire in the same card; the name of its pencil.
    lead?: ReactNode; editLabel?: string; form?: ParticipantForm; answers: ParticipantAnswers; missing: readonly string[]; erased?: readonly string[] | null; canEdit: boolean; whyReadOnly?: string; scope: "participant" | "team";
    onSave: (draft: ParticipantAnswers) => Promise<void>;
}) {
    const t = useT()
    const [editing, setEditing] = useSessionDraftState(`answers-editing-${scope}`, false, {dirty: () => false});
    const [error, setError] = useState("");
    const editable = !!form && canEdit && hasChangeable(form, missing);
    // The card swaps its button for the form and back: the keyboard follows, but only after a press (a restored draft takes no focus).
    const pressed = useRef<Element | null>(null);
    useEffect(() => {
        pressed.current?.querySelector<HTMLElement>(editing ? ".event-pp-form :is(input,select,textarea,button):not(.event-brand-help,.event-pp-field__lock,:disabled)" : ".event-pp-card__actions button")?.focus();
    }, [editing]);
    const save = async (draft: ParticipantAnswers) => {
        setError("");
        try { await onSave(draft); } catch (failure) { setError(failure instanceof Error ? failure.message : t("participation.form.saveFailed")); throw failure; }
    };
    const action = editable && !editing ? <IconAction label={editLabel ?? t("participation.form.edit")} icon={<Pencil size={18} aria-hidden="true" />} onClick={button => { pressed.current = button.closest(".event-pp-card"); setError(""); setEditing(true); }} /> : undefined;
    return <Card title={title} note={note} actions={action}>
        {lead}
        {missing.length > 0 && !editing && <p className="event-pp-invite__note"><span className="ib-tag ib-tag--warn">{t("participation.missing.badge")}</span> {t("participation.form.missingNote")}</p>}
        {form && (editing ? <AnswersForm form={form} saved={answers} fillable={missing} erased={erased ?? []} scope={scope} error={error} onCancel={() => setEditing(false)} onSave={save} />
            : <AnswersRead form={form} answers={answers} missing={missing} erased={erased ?? []} />)}
        {!editable && !editing && whyReadOnly && <p className="event-part__note">{whyReadOnly}</p>}
    </Card>;
}
