"use client";

import type {ReactNode} from "react";
import {AlertCircle, ArrowDown, ArrowUp, ChevronDown, Copy, GripVertical, Trash2} from "lucide-react";
import type {FormBlock} from "@/api/manageParticipantForm";
import {richTextPlainText} from "@/components/event/content/richTextState";
import {isFormField} from "@/components/event/manage/participantFormEditor";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {useSortableItem} from "@/components/ui/Sortable";
import {useT} from "@/i18n/useT";
import {t} from "@/i18n/t";
import "./questionCard.css";

function blockKind(block: FormBlock): string {
    if (isFormField(block)) return t("manage.fields.block.question");
    if (block.type === "section") return t("manage.fields.block.section");
    if (block.type === "text") return t("manage.fields.block.text");
    if (block.type === "divider") return t("manage.fields.block.divider");
    return block.type;
}

// One block of a form as a card, the same on the fields tabs and on «Форми». At rest: the question, its *, the answer
// type and the arrow. The drag handle and the actions show on hover or keyboard focus inside the card (on touch: in the
// opened card); their place is kept, so nothing moves. It stands inside a Sortable.
export function QuestionCard({block, index, count, type, open, selected, invalid, canEdit, disabled, onSelect, onToggle, onMove, onDuplicate, onDelete, children}: {
    block: FormBlock;
    index: number;
    count: number;
    /** The name of the answer type of a question. */
    type?: string;
    open: boolean;
    selected?: boolean;
    /** The block has an error the person may see now. */
    invalid?: boolean;
    canEdit: boolean;
    disabled: boolean;
    onSelect?: () => void;
    onToggle: () => void;
    onMove: (direction: -1 | 1) => void;
    onDuplicate: () => void;
    onDelete: () => void;
    children: ReactNode;
}) {
    const t = useT()
    const sortable = useSortableItem(block.id, disabled);
    const n = index + 1;
    const bodyID = `form-block-body-${block.id}`;
    const toggleLabel = open ? t("manage.blocks.toggle.collapse") : t("manage.blocks.toggle.expand");
    const summary = block.type === "section" ? block.label : block.type === "text" ? richTextPlainText(block.richText) : "";
    const outsideActions = (target: EventTarget) => !(target as Element).closest(".question-card__actions");

    return <section {...sortable.itemProps} className={`question-card event-form-card${selected ? " is-selected" : ""}${open ? " is-open" : ""}${invalid ? " is-invalid" : ""}`} data-editor-block-id={block.id} aria-label={`${blockKind(block)} ${n}`} tabIndex={0}
        onClick={event => {if (outsideActions(event.target)) onSelect?.();}} onFocusCapture={event => {if (outsideActions(event.target)) onSelect?.();}}
        onKeyDown={event => {if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {event.preventDefault(); onSelect?.(); if (!open) onToggle();}}}>
        {/* The whole row toggles the card except its actions; the title and the arrow have no handlers of their own. */}
        <div className="question-card__head" onClick={event => {if (outsideActions(event.target)) onToggle();}}>
            {/* The number stands at rest; the drag handle takes its place on hover and focus. */}
            <div className="question-card__lead">
                <span className="question-card__number" aria-hidden="true">{n}</span>
                {canEdit && <div className="question-card__actions"><EventTooltip content={t("manage.blocks.drag.tooltip")}>{id => <button type="button" className="ib-icon-btn question-card__drag" {...sortable.handleProps} aria-label={t("manage.blocks.drag.aria", {n})} aria-describedby={`${id} ${sortable.handleProps["aria-describedby"]}`} disabled={disabled}><GripVertical size={16} aria-hidden="true" /></button>}</EventTooltip></div>}
            </div>
            <button type="button" className="question-card__title" aria-expanded={open} aria-controls={bodyID}>
                {isFormField(block) ? <>
                    <span className={`question-card__question${block.label.trim() ? "" : " is-empty"}`}>{block.label.trim() || t("manage.fields.editor.untitledQuestion")}</span>
                    {block.required && <span className="event-field-required" aria-label={t("manage.fields.requiredField")}>*</span>}
                </> : <><strong>{blockKind(block)}</strong>{summary && <span className="question-card__summary">{summary}</span>}</>}
            </button>
            {invalid && !open && <span className="question-card__mark" role="img" aria-label={t("manage.fields.card.invalid")}><AlertCircle size={16} aria-hidden="true" /></span>}
            {canEdit && <div className="question-card__actions">
                <EventTooltip content={t("manage.fields.editor.moveUp", {n})} silent>{() => <button type="button" className="ib-icon-btn" aria-label={t("manage.fields.editor.moveUp", {n})} disabled={index === 0 || disabled} onClick={() => onMove(-1)}><ArrowUp size={16} aria-hidden="true" /></button>}</EventTooltip>
                <EventTooltip content={t("manage.fields.editor.moveDown", {n})} silent>{() => <button type="button" className="ib-icon-btn" aria-label={t("manage.fields.editor.moveDown", {n})} disabled={index === count - 1 || disabled} onClick={() => onMove(1)}><ArrowDown size={16} aria-hidden="true" /></button>}</EventTooltip>
                <EventTooltip content={t("manage.blocks.duplicateAria", {n})} silent>{() => <button type="button" className="ib-icon-btn" aria-label={t("manage.blocks.duplicateAria", {n})} disabled={disabled} onClick={onDuplicate}><Copy size={16} aria-hidden="true" /></button>}</EventTooltip>
                <EventTooltip content={t("manage.fields.editor.delete", {n})} silent>{() => <button type="button" className="ib-icon-btn ib-btn--danger-icon" aria-label={t("manage.fields.editor.delete", {n})} disabled={disabled} onClick={onDelete}><Trash2 size={16} aria-hidden="true" /></button>}</EventTooltip>
            </div>}
            {type && <span className="question-card__type">{type}</span>}
            <button type="button" className="ib-icon-btn question-card__toggle" aria-expanded={open} aria-controls={bodyID} aria-label={toggleLabel}><ChevronDown size={18} aria-hidden="true" /></button>
        </div>
        {open && <div className="event-content-editor__block-body" id={bodyID}>{children}</div>}
    </section>;
}
