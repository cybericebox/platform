"use client";

import { useT } from "@/i18n/useT"
import type {FocusEventHandler} from "react";
import type {FormBlock, FormField} from "@/api/manageParticipantForm";
import {EventRichTextEditor} from "@/components/event/manage/EventLexicalEditor";
import {emptyRichText} from "@/components/event/content/richTextState";
import {changeInput, isChoiceInput, isFormField, setStaffOnly} from "@/components/event/manage/participantFormEditor";
import {FieldLabel} from "@/components/event/manage/FieldLabel";
import {FormCheckSettings, FormConditionEditor, FormDateSettings, FormFileSettings, FormLookSettings, FormOptionsEditor} from "@/components/event/manage/FormFieldControls";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {QuestionCard} from "@/components/event/manage/forms/QuestionCard";
import {t} from "@/i18n/t";

export type FieldsScope = "participant" | "team";

const inputOptions = (): {value: FormField["input"]; label: string}[] => [
    {value: "text", label: t("manage.fields.input.text")},
    {value: "long_text", label: t("manage.fields.input.longText")},
    {value: "number", label: t("manage.fields.input.number")},
    {value: "select", label: t("manage.fields.input.select")},
    {value: "multi_select", label: t("manage.fields.input.multiSelect")},
    {value: "checkbox", label: t("manage.fields.input.checkbox")},
    {value: "file", label: t("manage.fields.input.file")},
    {value: "date", label: t("manage.fields.input.date")},
];

// A question of the fields tabs: the shared card with the settings of this list in it.
export function FormBlockCard({blocks, index, scope, canEdit, disabled, open, selected, errors, onLeave, onSelect, onToggle, onChange, onMove, onDuplicate, onDelete}: {
    blocks: FormBlock[];
    index: number;
    scope: FieldsScope;
    canEdit: boolean;
    disabled: boolean;
    open: boolean;
    selected: boolean;
    /** The errors of the block the person may see now. */
    errors: Record<string, string | undefined>;
    onLeave: (field: string) => FocusEventHandler<HTMLElement>;
    onSelect: () => void;
    onToggle: () => void;
    onChange: (blocks: FormBlock[]) => void;
    onMove: (direction: -1 | 1) => void;
    onDuplicate: () => void;
    onDelete: () => void;
}) {
    const t = useT()
    const block = blocks[index];
    const n = index + 1;
    const fieldError = (field: string) => errors[field] && <span className="event-content-editor__field-error" id={`${block.id}-${field}-error`} role="alert">{errors[field]}</span>;
    const errorProps = (field: string) => ({"aria-invalid": !!errors[field] || undefined, "aria-describedby": errors[field] ? `${block.id}-${field}-error` : undefined});
    const update = (value: FormBlock) => onChange(blocks.map((item, position) => position === index ? value : item));
    const left = (field: string) => ({onBlur: onLeave(field)});

    return <QuestionCard block={block} index={index} count={blocks.length} type={isFormField(block) ? inputOptions().find(option => option.value === block.input)?.label : undefined}
        open={open} selected={selected} invalid={Object.values(errors).some(Boolean)} canEdit={canEdit} disabled={disabled} onSelect={onSelect} onToggle={onToggle} onMove={onMove} onDuplicate={onDuplicate} onDelete={onDelete}>
        {errors.block && <p className="event-content-editor__block-error" role="alert">{errors.block}</p>}
        {isFormField(block) ? <>
            <div className="event-form-card__main">
                <label className="event-manage-field"><span>{t("manage.fields.block.question")}<span className="event-field-required">*</span></span><input {...errorProps("label")} {...left("label")} className="event-manage-input" value={block.label} onChange={e => update({...block, label: e.target.value})} disabled={disabled} placeholder={t("manage.fields.editor.questionPlaceholder")} />{fieldError("label")}</label>
                <div className="event-manage-field" role={errors.input ? "group" : undefined} aria-label={errors.input ? t("manage.fields.editor.answerTypeFor", {n}) : undefined} {...errorProps("input")}><span>{t("manage.fields.editor.answerType")}</span><EventSelect ariaLabel={t("manage.fields.editor.answerTypeFor", {n})} value={block.input} options={block.staffOnly ? inputOptions().filter(option => option.value !== "file") : inputOptions()} disabled={disabled} onValueChange={value => onChange(changeInput(blocks, index, value as FormField["input"]))} />{fieldError("input")}</div>
                <div className="event-form-card__switches">
                    {!block.staffOnly && <EventSwitch className="event-manage-form__switch" checked={!!block.required} onCheckedChange={checked => update({...block, required: checked})} disabled={disabled} label={t("manage.fields.editor.answerRequired")} />}
                    {!block.staffOnly && <EventSwitch className="event-manage-form__switch" checked={!!block.editable} onCheckedChange={checked => update({...block, editable: checked || undefined})} disabled={disabled} label={scope === "team" ? t("manage.fields.editor.editableTeam") : t("manage.fields.editor.editableParticipant")} />}
                    <EventSwitch className="event-manage-form__switch" checked={!!block.staffOnly} onCheckedChange={checked => onChange(setStaffOnly(blocks, index, checked))} disabled={disabled}
                        label={<FieldLabel label={t("manage.fields.editor.staffOnly")} help={scope === "team" ? t("manage.fields.editor.staffOnlyHelpTeam") : t("manage.fields.editor.staffOnlyHelpParticipant")} />} />
                </div>
            </div>
            <label className="event-manage-field"><span>{scope === "team" ? t("manage.fields.editor.helpTeam") : t("manage.fields.editor.helpParticipant")}</span><input className="event-manage-input" value={block.help ?? ""} onChange={e => update({...block, help: e.target.value || undefined})} disabled={disabled} placeholder={t("manage.fields.editor.optional")} /></label>
            {isChoiceInput(block.input) && <div onBlur={onLeave("options")}><FormOptionsEditor blocks={blocks} index={index} disabled={disabled} onChange={onChange} errors={errors} /></div>}
            <div onBlur={onLeave("check")}><FormCheckSettings blocks={blocks} index={index} disabled={disabled} onChange={onChange} errors={errors} /></div>
            <FormLookSettings blocks={blocks} index={index} disabled={disabled} onChange={onChange} />
            {block.input === "file" && <div onBlur={event => {onLeave("fileTypes")(event); onLeave("maxSizeMB")(event);}}><FormFileSettings blocks={blocks} index={index} disabled={disabled} onChange={onChange} errors={errors} /></div>}
            {block.input === "date" && <div onBlur={event => {for (const field of ["dateMode", "minDate", "maxDate"]) onLeave(field)(event);}}><FormDateSettings blocks={blocks} index={index} disabled={disabled} onChange={onChange} errors={errors} /></div>}
            <div onBlur={onLeave("condition")}><FormConditionEditor blocks={blocks} index={index} disabled={disabled} onChange={onChange} errors={errors} /></div>
        </> : block.type === "section" ? <label className="event-manage-field"><span>{t("manage.fields.block.section")}<span className="event-field-required">*</span></span><input {...errorProps("label")} {...left("label")} className="event-manage-input" value={block.label ?? ""} onChange={e => update({...block, label: e.target.value})} disabled={disabled} />{fieldError("label")}</label>
            : block.type === "text" ? <div className="event-manage-field" role="group" aria-label={t("manage.fields.block.text")} {...errorProps("richText")} {...left("richText")}><span>{t("manage.fields.block.text")}<span className="event-field-required">*</span></span><EventRichTextEditor value={block.richText ?? emptyRichText()} onChange={value => update({...block, richText: value})} variables={[]} values={{}} disabled={disabled} ariaLabel={t("manage.fields.block.text")} />{fieldError("richText")}</div>
                : block.type === "divider" ? <p>{t("manage.fields.editor.dividerNote")}</p> : <p>{t("manage.fields.editor.unsupported")}</p>}
    </QuestionCard>;
}
