"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import "./answerSettings.css";

import { useT } from "@/i18n/useT"
import {useEffect, useRef, useState, type ClipboardEvent} from "react";
import {ArrowDown, ArrowUp, GripVertical, Plus, X} from "lucide-react";
import {Sortable, useSortableItem} from "@/components/ui/Sortable";
import {checkText, maxPatternBytes, maxScale} from "@/components/event/answerCheck";
import type {ConditionOperator, FileKind, FormBlock, FormField} from "@/api/manageParticipantForm";
import {DateAnswerInput} from "@/components/event/DateAnswerInput";
import {addOptionAfter, checkNeeds, checkRules, createCheck, pasteOptions, reorderOptions, conditionOperators, conditionSources, dateModeFor, dateModeOf, defaultFileMB, fileKinds, maxFileMB, officeFileKinds, defaultCondition, initialConditionValue, invalidOptions, isFormField, moveOption, removeOption, renameOption} from "@/components/event/manage/participantFormEditor";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {ManageFieldHelp} from "@/components/event/manage/ManageFieldLabel";
import {t} from "@/i18n/t";
import {EventTooltip} from "@/components/ui/EventTooltip";

/** errors: what the person may see now; nothing is red before that. */
type Props = {blocks: FormBlock[]; index: number; disabled: boolean; onChange: (blocks: FormBlock[]) => void; errors: Record<string, string | undefined>};

function fieldAt(blocks: FormBlock[], index: number): FormField | null {
    const block = blocks[index];
    return block && isFormField(block) ? block : null;
}

// Answer options of a choice question, as in Google Forms: every option is its own field; Enter adds the next one,
// pasting several lines makes several options, the handle or the arrows order them.
export function FormOptionsEditor({blocks, index, disabled, onChange, errors}: Props) {
    const t = useT()
    const [focusAt, setFocusAt] = useState<number | null>(null);
    const field = fieldAt(blocks, index);
    if (!field) return null;
    const options = field.options ?? [];
    const optionError = !options.length ? errors.options : undefined;
    const invalid = errors.options ? invalidOptions(options) : new Set<number>();
    const ids = options.map((_, position) => `${field.id}-option-${position}`);
    const add = (after: number) => {onChange(addOptionAfter(blocks, index, after)); setFocusAt(after + 1);};
    const paste = (event: ClipboardEvent<HTMLInputElement>, position: number) => {
        const lines = event.clipboardData.getData("text").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        if (lines.length < 2) return;
        event.preventDefault();
        onChange(pasteOptions(blocks, index, position, lines));
        setFocusAt(position + lines.length - 1);
    };
    return <div className="event-manage-field" role="group" aria-label={t("manage.fields.editor.optionsFor", {n: index + 1})} aria-invalid={!!optionError || undefined} aria-describedby={optionError ? `${field.id}-options-error` : undefined}>
        <span>{t("manage.fields.editor.options")}<span className="event-field-required">*</span></span>
        {optionError && <p id={`${field.id}-options-error`} className="event-content-editor__field-error" role="alert">{optionError}</p>}
        <Sortable ids={ids} itemName={id => options[ids.indexOf(id)] || t("manage.fields.editor.option", {n: ids.indexOf(id) + 1})} onMove={(from, to) => onChange(reorderOptions(blocks, index, from, to))}>
            <div className="event-form-options">{options.map((option, position) => <OptionRow key={ids[position]} id={ids[position]} option={option} n={position + 1} count={options.length} disabled={disabled}
                problem={invalid.has(position) ? option.trim() ? t("manage.fields.editor.optionRepeated") : t("manage.fields.editor.optionEmpty") : null}
                focus={focusAt === position} onFocused={() => setFocusAt(null)}
                onText={value => onChange(renameOption(blocks, index, position, value))} onEnter={() => add(position)} onPaste={event => paste(event, position)}
                onMove={direction => onChange(moveOption(blocks, index, position, direction))} onRemove={() => onChange(removeOption(blocks, index, position))} />)}</div>
        </Sortable>
        {!disabled && <button className="ib-btn event-form-options__add" type="button" onClick={() => add(options.length - 1)}><Plus size={15} /> {t("manage.fields.editor.addOption")}</button>}
    </div>;
}

function OptionRow({id, option, n, count, disabled, problem, focus, onFocused, onText, onEnter, onPaste, onMove, onRemove}: {
    id: string; option: string; n: number; count: number; disabled: boolean; problem: string | null; focus: boolean; onFocused: () => void;
    onText: (value: string) => void; onEnter: () => void; onPaste: (event: ClipboardEvent<HTMLInputElement>) => void; onMove: (direction: -1 | 1) => void; onRemove: () => void;
}) {
    const t = useT()
    const sortable = useSortableItem(id, disabled);
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {if (focus) {input.current?.focus(); onFocused();}}, [focus, onFocused]);
    const errorID = `${id}-error`;
    return <div className="event-form-options__row" {...sortable.itemProps}>
        {!disabled && <button type="button" className="ib-icon-btn event-form-options__drag" {...sortable.handleProps} aria-label={t("manage.blocks.drag.aria", {n})}><GripVertical size={16} aria-hidden="true" /></button>}
        <input ref={input} className="event-manage-input" value={option} aria-label={t("manage.fields.editor.option", {n})} aria-invalid={!!problem} aria-describedby={problem ? errorID : undefined} placeholder={t("manage.fields.editor.option", {n})} disabled={disabled}
            onChange={event => onText(event.target.value)} onPaste={onPaste} onKeyDown={event => {if (event.key === "Enter" && !event.nativeEvent.isComposing) {event.preventDefault(); onEnter();}}} />
        {!disabled && <div className="event-content-editor__block-actions">
            <EventTooltip content={t("manage.fields.editor.moveOptionUp", {n})} silent>{() => <button type="button" aria-label={t("manage.fields.editor.moveOptionUp", {n})} disabled={n === 1} onClick={() => onMove(-1)}><ArrowUp size={16} /></button>}</EventTooltip>
            <EventTooltip content={t("manage.fields.editor.moveOptionDown", {n})} silent>{() => <button type="button" aria-label={t("manage.fields.editor.moveOptionDown", {n})} disabled={n === count} onClick={() => onMove(1)}><ArrowDown size={16} /></button>}</EventTooltip>
            <EventTooltip content={t("manage.fields.editor.removeOption", {n})} silent>{() => <button type="button" className="event-content-editor__danger ib-btn--danger-icon" aria-label={t("manage.fields.editor.removeOption", {n})} disabled={count === 1} onClick={onRemove}><X size={16} /></button>}</EventTooltip>
        </div>}
        {problem && <p className="event-content-editor__field-error" id={errorID}>{problem}</p>}
    </div>;
}

// «Вигляд» of a question that can be drawn two ways: a one-of-options question as a list or buttons, a number as a
// field or a scale.
export function FormLookSettings({blocks, index, disabled, onChange}: Omit<Props, "errors">) {
    const t = useT()
    const field = fieldAt(blocks, index);
    if (!field || field.input !== "select" && field.input !== "number") return null;
    const update = (patch: Partial<FormField>) => onChange(blocks.map((block, position) => position === index ? {...field, ...patch} : block));
    const choice = field.input === "select";
    const max = field.scaleMax ?? 5;
    return <div className="event-form-answer__row">
        <div className="event-manage-field"><span>{t("manage.fields.look.title")}</span>
            <EventSelect ariaLabel={t("manage.fields.look.title")} disabled={disabled} value={field.look ?? "plain"}
                options={choice ? [{value: "plain", label: t("manage.fields.look.list")}, {value: "radio", label: t("manage.fields.look.radio")}] : [{value: "plain", label: t("manage.fields.look.input")}, {value: "scale", label: t("manage.fields.look.scale")}]}
                onValueChange={value => update(value === "scale" ? {look: "scale", scaleMax: 5, check: undefined} : {look: value === "radio" ? "radio" : undefined, scaleMax: undefined, lowLabel: undefined, highLabel: undefined})} />
        </div>
        {field.look === "scale" && <>
            <div className="event-manage-field"><span>{t("manage.fields.scale.max")}</span><EventSelect ariaLabel={t("manage.fields.scale.max")} disabled={disabled} value={String(max)}
                options={Array.from({length: maxScale - 1}, (_, position) => ({value: String(position + 2), label: String(position + 2)}))} onValueChange={value => update({scaleMax: Number(value)})} /></div>
            <label className="event-manage-field"><span>{t("manage.fields.scale.low")}</span><input className="event-manage-input" maxLength={60} value={field.lowLabel ?? ""} disabled={disabled} onChange={event => update({lowLabel: event.target.value || undefined})} /></label>
            <label className="event-manage-field"><span>{t("manage.fields.scale.high", {max})}</span><input className="event-manage-input" maxLength={60} value={field.highLabel ?? ""} disabled={disabled} onChange={event => update({highLabel: event.target.value || undefined})} /></label>
        </>}
    </div>;
}

// «Перевірка відповіді»: one switch; under it what to check, the rule, its settings and the organiser's error text.
export function FormCheckSettings({blocks, index, disabled, onChange, errors}: Props) {
    const t = useT()
    const field = fieldAt(blocks, index);
    const rules = field ? checkRules(field) : [];
    if (!field || !rules.length) return null;
    const check = field.check;
    const set = (next: FormField["check"]) => onChange(blocks.map((block, position) => position === index ? {...field, check: next} : block));
    const patch = (value: Partial<NonNullable<FormField["check"]>>) => check && set({...check, ...value, ...(value.value === "" ? {value: undefined} : {})});
    const rule = rules.find(item => item.type === check?.type) ?? rules[0];
    const needs = check ? checkNeeds(check) : {};
    const range = check?.type === "number" && check.op === "range";
    const errorID = `${field.id}-check-error`;
    const number = (key: "min" | "max", label: string) => <label className="event-manage-field"><span>{label}</span>
        <PlainNumberField className="event-manage-input" disabled={disabled} value={check?.[key] ?? ""} aria-invalid={!!errors.check || undefined} aria-describedby={errors.check ? errorID : undefined}
            onChange={event => patch({[key]: event.target.value === "" ? undefined : Number(event.target.value)})} /></label>;
    const text = (label: string, value: string, onText: (value: string) => void, extra: {maxLength: number; placeholder?: string}) => <label className="event-manage-field"><span>{label}</span>
        <input className="event-manage-input" disabled={disabled} value={value} {...extra} onChange={event => onText(event.target.value)} /></label>;
    return <div className="event-form-answer" role="group" aria-label={t("manage.fields.check.title")}>
        <div className="event-manage-form__condition-switch">
            <EventSwitch className="event-manage-form__switch" checked={!!check} disabled={disabled} onCheckedChange={on => set(on ? createCheck(rules[0].type, rules[0].ops[0]) : undefined)} label={t("manage.fields.check.title")} />
            <ManageFieldHelp title={t("manage.fields.check.title")} help={t("manage.fields.check.help")} />
        </div>
        {check && <div className="event-form-answer__row">
            {rules.length > 1 && <div className="event-manage-field"><span>{t("manage.fields.check.type")}</span><EventSelect ariaLabel={t("manage.fields.check.type")} disabled={disabled} value={rule.type}
                options={rules.map(item => ({value: item.type, label: t(`manage.fields.check.type.${item.type}`)}))}
                onValueChange={value => {const next = rules.find(item => item.type === value)!; set({...createCheck(next.type, next.ops[0]), message: check.message});}} /></div>}
            {!range && <div className="event-manage-field"><span>{t("manage.fields.check.rule")}</span><EventSelect ariaLabel={t("manage.fields.check.rule")} disabled={disabled} value={check.op}
                options={rule.ops.map(op => ({value: op, label: t(`manage.fields.check.op.${op}`)}))} onValueChange={op => set({...createCheck(rule.type, op), message: check.message})} /></div>}
            {needs.value && (check.type === "pattern"
                ? text(t("manage.fields.check.pattern"), check.value ?? "", value => patch({value}), {maxLength: maxPatternBytes, placeholder: "[A-Z]{2}[0-9]{6}"})
                : text(t("manage.fields.check.value"), check.value ?? "", value => patch({value}), {maxLength: 200}))}
            {needs.min && number("min", t(range || check.op === "between" ? "manage.fields.check.min" : check.type === "count" ? "manage.fields.check.count" : "manage.fields.check.number"))}
            {needs.max && number("max", t(range || check.op === "between" ? "manage.fields.check.max" : "manage.fields.check.number"))}
            {range && <EventCheckbox checked={!!check.integer} disabled={disabled} label={t("manage.fields.check.whole")} onCheckedChange={integer => patch({integer: integer || undefined})} />}
        </div>}
        {check?.type === "pattern" && <small className="event-split__muted">{t("manage.fields.check.patternHelp")}</small>}
        {check && text(t("manage.fields.check.message"), check.message ?? "", message => patch({message: message || undefined}), {maxLength: 200, placeholder: checkText({...field, check: {...check, message: undefined}})})}
        {errors.check && <p id={errorID} className="event-content-editor__field-error" role="alert">{errors.check}</p>}
    </div>;
}

// A “File” question: allowed formats (several may be ticked) and the size
// limit. One file per answer.
export function FormFileSettings({blocks, index, disabled, onChange, errors}: Props) {
    const t = useT()
    const field = fieldAt(blocks, index);
    if (!field) return null;
    const types = field.fileTypes ?? [];
    const update = (patch: Partial<FormField>) => onChange(blocks.map((block, position) => position === index ? {...field, ...patch} : block));
    const size = field.maxSizeMB ?? defaultFileMB;
    const sizeInvalid = !!errors.maxSizeMB;
    const typesMissing = !!errors.fileTypes && !types.length;
    const sizeID = `${field.id}-file-size`;
    // Keeps the formats in their fixed order.
    const setKinds = (kinds: FileKind[], checked: boolean) => update({fileTypes: fileKinds.filter(kind => kinds.includes(kind) ? checked : types.includes(kind))});
    const kindBox = (kind: FileKind) => <EventCheckbox key={kind} checked={types.includes(kind)} disabled={disabled} label={t(`manage.fields.fileKind.${kind}`)} onCheckedChange={checked => setKinds([kind], checked)} />;
    return <div className="event-form-file-settings">
        <div className="event-manage-field" role="group" aria-label={t("manage.fields.editor.fileTypesFor", {n: index + 1})} aria-invalid={typesMissing || undefined} aria-describedby={typesMissing ? `${field.id}-file-types-error` : undefined}>
            <span>{t("manage.fields.editor.fileTypes")}<span className="event-field-required">*</span></span>
            <div className="event-form-file-settings__types">
                {(["pdf", "image"] as FileKind[]).map(kind => kindBox(kind))}
                <div className="event-form-file-settings__group">
                    <EventCheckbox checked={officeFileKinds.every(kind => types.includes(kind))} disabled={disabled} label={t("manage.fields.fileKind.office")} onCheckedChange={checked => setKinds(officeFileKinds, checked)} />
                    <div className="event-form-file-settings__sub">{officeFileKinds.map(kind => kindBox(kind))}</div>
                </div>
                {(["text", "archive"] as FileKind[]).map(kind => kindBox(kind))}
            </div>
            {typesMissing && <p id={`${field.id}-file-types-error`} className="event-content-editor__field-error" role="alert">{t("manage.fields.editor.fileTypesEmpty")}</p>}
        </div>
        <div className="event-manage-field"><label htmlFor={sizeID}>{t("manage.fields.editor.fileSize")}</label>
            <PlainNumberField id={sizeID} className="event-manage-input event-form-file-settings__size" min={1} max={maxFileMB} step={1} value={Number.isNaN(size) ? "" : size} aria-invalid={sizeInvalid} aria-describedby={sizeInvalid ? `${sizeID}-error` : undefined} disabled={disabled} onChange={e => update({maxSizeMB: e.target.value === "" ? Number.NaN : Number(e.target.value)})} />
            <small>{t("manage.fields.editor.fileSizeHint", {max: maxFileMB})}</small>
            {sizeInvalid && <p id={`${sizeID}-error`} className="event-content-editor__field-error" role="alert">{t("manage.fields.validation.fileSize", {n: index + 1, max: maxFileMB})}</p>}
        </div>
    </div>;
}

// “Date / time” settings: the date, the time or both (at least one), and
// optional earliest and latest answers.
export function FormDateSettings({blocks, index, disabled, onChange, errors}: Props) {
    const t = useT()
    const field = fieldAt(blocks, index);
    if (!field) return null;
    const mode = dateModeOf(field);
    const noParts = !!errors.dateMode && field.dateMode === "none";
    const parts = {date: field.dateMode !== "time" && field.dateMode !== "none", time: field.dateMode === "time" || field.dateMode === "datetime"};
    const update = (patch: Partial<FormField>) => onChange(blocks.map((block, position) => position === index ? {...field, ...patch} : block));
    const n = index + 1;
    return <div className="event-form-date-settings">
        <div className="event-manage-field" role="group" aria-label={t("manage.fields.editor.datePartsFor", {n})} aria-invalid={noParts || undefined} aria-describedby={noParts ? `${field.id}-date-parts-error` : undefined}><span>{t("manage.fields.editor.dateParts")}<span className="event-field-required">*</span></span>
            <div className="event-form-date-settings__parts">{(["date", "time"] as const).map(part => <EventCheckbox key={part} checked={parts[part]} disabled={disabled} label={t(`manage.fields.editor.dateParts.${part}`)} onCheckedChange={checked => update({dateMode: dateModeFor({...parts, [part]: checked}), minDate: undefined, maxDate: undefined})} />)}</div>
            {noParts && <p id={`${field.id}-date-parts-error`} className="event-content-editor__field-error" role="alert">{t("manage.fields.editor.datePartsEmpty")}</p>}
        </div>
        {field.dateMode !== "none" && <>
            <div className="event-manage-field" role="group" aria-label={t("manage.fields.editor.minDate")} aria-invalid={!!errors.minDate || undefined} aria-describedby={errors.minDate ? `${field.id}-minDate-error` : undefined}><span>{t("manage.fields.editor.minDate")}</span><DateAnswerInput mode={mode} value={field.minDate ?? ""} onChange={value => update({minDate: value || undefined})} ariaLabel={t("manage.fields.editor.minDateFor", {n})} disabled={disabled} />{errors.minDate && <p id={`${field.id}-minDate-error`} className="event-content-editor__field-error" role="alert">{errors.minDate}</p>}</div>
            <div className="event-manage-field" role="group" aria-label={t("manage.fields.editor.maxDate")} aria-invalid={!!errors.maxDate || undefined} aria-describedby={errors.maxDate ? `${field.id}-maxDate-error` : undefined}><span>{t("manage.fields.editor.maxDate")}</span><DateAnswerInput mode={mode} value={field.maxDate ?? ""} onChange={value => update({maxDate: value || undefined})} ariaLabel={t("manage.fields.editor.maxDateFor", {n})} disabled={disabled} />{errors.maxDate && <p id={`${field.id}-maxDate-error`} className="event-content-editor__field-error" role="alert">{errors.maxDate}</p>}</div>
        </>}
    </div>;
}

const operatorLabel = (): Record<ConditionOperator, string> => ({
    equals: t("manage.fields.editor.equals"), not_equals: t("manage.fields.editor.notEquals"),
    before: t("manage.fields.editor.before"), after: t("manage.fields.editor.after"),
});

// «Показувати за умовою»: one switch, the rule on an earlier question opens under it. The same on fields and forms.
export function FormConditionEditor({blocks, index, disabled, onChange, errors}: Props) {
    const t = useT()
    const field = fieldAt(blocks, index);
    if (!field) return null;
    const sources = conditionSources(blocks, index);
    const condition = field.condition;
    const conditionError = errors.condition;
    const source = condition ? sources.find(item => item.key === condition.fieldKey) : undefined;
    const n = index + 1;
    const update = (next: FormField["condition"]) => onChange(blocks.map((block, position) => position === index ? {...field, condition: next} : block));
    return <div className="event-manage-form__condition" role="group" aria-label={t("manage.fields.editor.visibilityFor", {n})} aria-invalid={!!conditionError || undefined} aria-describedby={conditionError ? `${field.id}-condition-error` : undefined}>
        <div className="event-manage-form__condition-switch">
            <EventSwitch className="event-manage-form__switch" checked={!!condition} disabled={disabled || (!condition && !sources.length)} onCheckedChange={checked => update(checked ? defaultCondition(blocks, index) : undefined)} label={t("manage.fields.editor.conditional")} />
            <ManageFieldHelp title={t("manage.fields.editor.conditional")} help={t("manage.fields.editor.visibilityHelp")} />
        </div>
        {conditionError && <p id={`${field.id}-condition-error`} className="event-content-editor__field-error" role="alert">{conditionError}</p>}
        {condition && <div className="event-manage-form__condition-fields">
            <EventSelect ariaLabel={t("manage.fields.editor.conditionSource", {n})} value={condition.fieldKey} options={[...(!source ? [{value: condition.fieldKey, label: t("manage.fields.editor.missingQuestion")}] : []), ...sources.map(item => ({value: item.key, label: item.label || t("manage.fields.editor.untitledQuestion")}))]} disabled={disabled} onValueChange={value => {const next = sources.find(item => item.key === value); if (next) update({fieldKey: value, operator: conditionOperators(next).includes(condition.operator) ? condition.operator : "equals", value: initialConditionValue(next)});}} />
            <EventSelect ariaLabel={t("manage.fields.editor.conditionOperator", {n})} value={condition.operator} options={conditionOperators(source).map(operator => ({value: operator, label: operatorLabel()[operator]}))} disabled={disabled} onValueChange={value => update({...condition, operator: value as ConditionOperator})} />
            {source?.input === "checkbox"
                ? <EventSelect ariaLabel={t("manage.fields.editor.conditionValue", {n})} value={String(condition.value === true)} options={[{value: "true", label: t("common.yes")}, {value: "false", label: t("common.no")}]} disabled={disabled} onValueChange={value => update({...condition, value: value === "true"})} />
                : source?.input === "date"
                ? <DateAnswerInput mode={dateModeOf(source)} value={String(condition.value)} onChange={value => update({...condition, value})} ariaLabel={t("manage.fields.editor.conditionValue", {n})} disabled={disabled} allowClear={false} />
                : source?.input === "select"
                    ? <EventSelect ariaLabel={t("manage.fields.editor.conditionValue", {n})} value={String(condition.value)} options={(source.options ?? []).filter(option => option.trim()).map(option => ({value: option, label: option}))} disabled={disabled} onValueChange={value => update({...condition, value})} />
                    : <input className="event-manage-input" aria-label={t("manage.fields.editor.conditionValue", {n})} type={source?.input === "number" ? "number" : "text"} value={String(condition.value)} onChange={e => update({...condition, value: source?.input === "number" && e.target.value !== "" ? Number(e.target.value) : e.target.value})} disabled={disabled} placeholder={t("manage.fields.editor.value")} />}
        </div>}
    </div>;
}
