"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {ArrowDown, ArrowUp, Copy, EyeOff, GripVertical, MoreHorizontal, Trash2} from "lucide-react";
import {replaceVariables} from "@/components/event/content/ContentBlocks";
import {richTextPlainText} from "@/components/event/content/richTextState";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {useSortableItem} from "@/components/ui/Sortable";
import {useT} from "@/i18n/useT";
import type {ContentBlock, ContentValue} from "@/types/eventContent";
import {blockPalette} from "./blockPalette";

// One block in the list of a page: it is picked here and its settings stand beside the preview.
export function PageBlockRow({block, index, count, values, canEdit, selected, invalid, conditional, onSelect, onMove, onDuplicate, onDelete}: {
    block: ContentBlock;
    index: number;
    count: number;
    values: Record<string, ContentValue>;
    canEdit: boolean;
    selected: boolean;
    invalid: boolean;
    // Its condition is not always met: said quietly, the block stays in the list.
    conditional?: boolean;
    onSelect: () => void;
    onMove: (direction: -1 | 1) => void;
    onDuplicate: () => void;
    onDelete: () => void;
}) {
    const t = useT()
    const sortable = useSortableItem(block.id, !canEdit);
    const label = blockPalette().find(item => item.type === block.type)?.label ?? block.type;
    const raw = block.type === "section" ? block.label : block.title || (block.type === "text" ? richTextPlainText(block.richText, values) : "");
    const summary = block.type === "text" && !block.title ? raw ?? "" : replaceVariables(raw ?? "", values, new Map((block.variables ?? []).map(value => [value.name, value.format])), false, block.dateDisplays?.[block.type === "section" ? "label" : "title"]);

    return <section {...sortable.itemProps} className={`event-content-editor__block event-page-row${selected ? " is-selected" : ""}${invalid ? " is-invalid" : ""}`} data-editor-block-id={block.id} aria-label={`${label} ${index + 1}`}>
        {canEdit && <div className="event-content-editor__block-actions"><EventTooltip content={t("manage.blocks.drag.tooltip")}>{id => <button type="button" className="event-content-editor__drag" {...sortable.handleProps} aria-label={t("manage.blocks.drag.aria", {n: index + 1})} aria-describedby={`${id} ${sortable.handleProps["aria-describedby"]}`}><GripVertical size={16} /></button>}</EventTooltip></div>}
        <button type="button" className="event-page-row__name" aria-pressed={selected} onClick={onSelect}><strong>{label}{conditional && <EyeOff className="event-page-row__conditional" size={14} aria-label={t("manage.blocks.row.conditional")} role="img" />}</strong>{summary && <span>{summary}</span>}</button>
        {canEdit && <div className="event-content-editor__block-actions"><DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger type="button" aria-label={t("manage.blocks.row.more", {n: index + 1})}><MoreHorizontal size={16} aria-hidden="true" /></DropdownMenu.Trigger>
            <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox event-draft-menu" sideOffset={4} align="end" collisionPadding={8}>
                <DropdownMenu.Item className="ib-listbox__opt" disabled={index === 0} onSelect={() => onMove(-1)}><ArrowUp size={16} aria-hidden="true" />{t("manage.blocks.move.up")}</DropdownMenu.Item>
                <DropdownMenu.Item className="ib-listbox__opt" disabled={index === count - 1} onSelect={() => onMove(1)}><ArrowDown size={16} aria-hidden="true" />{t("manage.blocks.move.down")}</DropdownMenu.Item>
                <DropdownMenu.Item className="ib-listbox__opt" onSelect={onDuplicate}><Copy size={16} aria-hidden="true" />{t("manage.blocks.duplicate")}</DropdownMenu.Item>
                <DropdownMenu.Item className="ib-listbox__opt event-draft-menu__danger" onSelect={onDelete}><Trash2 size={16} aria-hidden="true" />{t("manage.blocks.delete.tooltip")}</DropdownMenu.Item>
            </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root></div>}
    </section>;
}
