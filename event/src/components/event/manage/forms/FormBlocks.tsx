"use client";

import {useState, type ReactNode} from "react";
import {Plus} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type {FormBlock, FormField} from "@/api/manageParticipantForm";
import {emptyRichText} from "@/components/event/content/richTextState";
import {EventRichTextEditor} from "@/components/event/manage/EventLexicalEditor";
import {FormCheckSettings, FormConditionEditor, FormLookSettings, FormOptionsEditor} from "@/components/event/manage/FormFieldControls";
import {changeInput, createFormField, duplicateBlock, isChoiceInput, isFormField} from "@/components/event/manage/participantFormEditor";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {QuestionCard} from "@/components/event/manage/forms/QuestionCard";
import {Sortable} from "@/components/ui/Sortable";
import {moveItem} from "@/components/ui/sortableOrder";
import {useT} from "@/i18n/useT";
import {t} from "@/i18n/t";

const inputOptions = (): {value: FormField["input"]; label: string}[] => [
    {value: "text", label: t("manage.fields.input.text")}, {value: "long_text", label: t("manage.fields.input.longText")},
    {value: "number", label: t("manage.fields.input.number")}, {value: "select", label: t("manage.fields.input.select")},
    {value: "multi_select", label: t("manage.fields.input.multiSelect")}, {value: "checkbox", label: t("manage.fields.input.checkbox")},
];

export type BlockWiring = {
    /** Errors of the block the person has already seen. */
    errors: (index: number) => Record<string, string | undefined>;
    leave: (id: string, field: string) => React.FocusEventHandler<HTMLElement>;
};

// «Додати блок»: what a form can be built of; it stands in the head of the card of the questions.
export function AddBlock({onAdd}: {onAdd: (block: FormBlock) => void}) {
    const t = useT()
    const additions: {label: string; make: () => FormBlock}[] = [
        {label: t("manage.fields.block.question"), make: createFormField},
        {label: t("manage.fields.block.section"), make: () => ({id: `section-${crypto.randomUUID()}`, type: "section", label: ""})},
        {label: t("manage.fields.block.text"), make: () => ({id: `text-${crypto.randomUUID()}`, type: "text", richText: emptyRichText()})},
        {label: t("manage.fields.block.divider"), make: () => ({id: `divider-${crypto.randomUUID()}`, type: "divider"})},
    ];
    return <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild><button className="ib-btn" type="button"><Plus size={16} aria-hidden="true" />{t("manage.surveys.addBlock")}</button></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={6} align="end" collisionPadding={16}>
            {additions.map(item => <DropdownMenu.Item key={item.label} className="ib-listbox__opt" onSelect={() => onAdd(item.make())}>{item.label}</DropdownMenu.Item>)}
        </DropdownMenu.Content></DropdownMenu.Portal>
    </DropdownMenu.Root>;
}

// The blocks of a form: the shared cards; the open one shows the settings of a survey question.
export function FormBlocks({blocks, open, disabled, onOpen, onChange, onRemove, wiring}: {
    blocks: FormBlock[]; open: string | null; disabled: boolean; wiring: BlockWiring;
    onOpen: (id: string | null) => void; onChange: (blocks: FormBlock[]) => void; onRemove: (index: number) => void;
}) {
    const t = useT()
    // While a card is dragged every card renders collapsed.
    const [dragging, setDragging] = useState(false);
    const update = (index: number, block: FormBlock) => onChange(blocks.map((item, position) => position === index ? block : item));
    const kind = (block: FormBlock) => isFormField(block) ? inputOptions().find(option => option.value === block.input)?.label ?? t("manage.fields.block.question")
        : block.type === "section" ? t("manage.fields.block.section") : block.type === "text" ? t("manage.fields.block.text") : t("manage.fields.block.divider");
    function duplicate(index: number) {
        const result = duplicateBlock(blocks, index);
        if (!result) return;
        onChange(result.blocks);
        onOpen(result.copy.id);
    }
    function body(block: FormBlock, index: number): ReactNode {
        const errors = wiring.errors(index);
        const issue = (field: string) => errors[field] && <span id={`survey-${block.id}-${field}-error`} className="event-manage-validation" role="alert">{errors[field]}</span>;
        const fieldProps = (field: string) => ({"aria-invalid": !!errors[field] || undefined, "aria-describedby": errors[field] ? `survey-${block.id}-${field}-error` : undefined});
        const required = <span className="event-field-required">*</span>;
        if (isFormField(block)) return <>
            <div className="event-form-card__main">
                <label className="event-manage-field"><span>{t("manage.fields.block.question")}{required}</span><input {...fieldProps("label")} onBlur={wiring.leave(block.id, "label")} className="event-manage-input" value={block.label} onChange={e => update(index, {...block, label: e.target.value})} disabled={disabled} placeholder={t("manage.fields.editor.questionPlaceholder")} />{issue("label")}</label>
                <div className="event-manage-field"><span>{t("manage.fields.editor.answerType")}</span><EventSelect ariaLabel={t("manage.fields.editor.answerTypeFor", {n: index + 1})} value={block.input} options={inputOptions()} disabled={disabled} onValueChange={value => onChange(changeInput(blocks, index, value as FormField["input"]))} /></div>
                <div className="event-form-card__switches">
                    <EventSwitch className="event-manage-form__switch" checked={!!block.required} onCheckedChange={checked => update(index, {...block, required: checked})} disabled={disabled} label={t("manage.fields.editor.answerRequired")} />
                    <EventSwitch className="event-manage-form__switch" checked={!!block.sensitive} onCheckedChange={checked => update(index, {...block, sensitive: checked || undefined})} disabled={disabled} label={t("manage.fields.editor.sensitive")} />
                </div>
            </div>
            <label className="event-manage-field"><span>{t("manage.surveys.hint")}</span><input className="event-manage-input" value={block.help ?? ""} onChange={e => update(index, {...block, help: e.target.value || undefined})} disabled={disabled} placeholder={t("manage.fields.editor.optional")} /></label>
            {isChoiceInput(block.input) && <div onBlur={wiring.leave(block.id, "options")}><FormOptionsEditor blocks={blocks} index={index} disabled={disabled} onChange={onChange} errors={errors} /></div>}
            <div onBlur={wiring.leave(block.id, "check")}><FormCheckSettings blocks={blocks} index={index} disabled={disabled} onChange={onChange} errors={errors} /></div>
            <FormLookSettings blocks={blocks} index={index} disabled={disabled} onChange={onChange} />
            <div onBlur={wiring.leave(block.id, "condition")}>
                <FormConditionEditor blocks={blocks} index={index} disabled={disabled} onChange={onChange} errors={errors} />
            </div>
        </>;
        if (block.type === "section") return <label className="event-manage-field"><span>{t("manage.fields.block.section")}{required}</span><input {...fieldProps("label")} onBlur={wiring.leave(block.id, "label")} className="event-manage-input" value={block.label ?? ""} onChange={e => update(index, {...block, label: e.target.value})} disabled={disabled} />{issue("label")}</label>;
        if (block.type === "text") return <div className="event-manage-field" role="group" aria-label={t("manage.fields.block.text")} {...fieldProps("richText")} onBlur={wiring.leave(block.id, "richText")}>
            <span>{t("manage.fields.block.text")}{required}</span><EventRichTextEditor value={block.richText ?? emptyRichText()} onChange={value => update(index, {...block, richText: value})} variables={[]} values={{}} disabled={disabled} ariaLabel={t("manage.fields.block.text")} />{issue("richText")}
        </div>;
        return <p className="forms-note">{t("manage.fields.editor.dividerNote")}</p>;
    }

    return blocks.length === 0 ? null : <Sortable ids={blocks.map(block => block.id)} itemName={id => {const block = blocks.find(item => item.id === id); return block && isFormField(block) ? block.label || t("manage.fields.editor.untitledQuestion") : block ? kind(block) : "";}}
        onMove={(from, to) => onChange(moveItem(blocks, from, to))} onDragStateChange={setDragging}>
        <div className="question-list">{blocks.map((block, index) => <QuestionCard key={block.id} block={block} index={index} count={blocks.length} type={isFormField(block) ? kind(block) : undefined}
            open={!dragging && open === block.id} invalid={Object.values(wiring.errors(index)).some(Boolean)} canEdit={!disabled} disabled={disabled} onToggle={() => onOpen(open === block.id ? null : block.id)}
            onMove={direction => onChange(moveItem(blocks, index, index + direction))} onDuplicate={() => duplicate(index)} onDelete={() => onRemove(index)}>
            <div className="forms-body">{body(block, index)}</div>
        </QuestionCard>)}</div>
    </Sortable>;
}
