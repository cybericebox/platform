"use client";

import { useT } from "@/i18n/useT"
import {useRef, useState, type KeyboardEvent as ReactKeyboardEvent} from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import {ArrowDown, ArrowUp, Columns3, GripVertical} from "lucide-react";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {Sortable, useSortableItem} from "@/components/ui/Sortable";
import {functionalAllowed} from "@/utils/consent";
import {STORAGE_TABLE_COLUMNS} from "@/utils/storageKeys";
import type {ListColumn} from "@/api/manageListColumns";
import {moveColumn, resolveTableColumns, toSavedColumns, type ColumnDefinition, type TableColumn} from "./listColumns";
import "./manageTable.css";

function readSaved(): Record<string, ListColumn[]> {
    try {
        const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_TABLE_COLUMNS) ?? "{}");
        return stored && typeof stored === "object" ? stored as Record<string, ListColumn[]> : {};
    } catch {return {};}
}

// Which columns of a panel table show and in what order. It is the person's own choice, kept in this browser when
// functional storage is allowed; a locked column always shows and stays first.
export function useTableColumns(name: string, definitions: ColumnDefinition[]) {
    const [saved, setSaved] = useState<ListColumn[]>(() => {const list = readSaved()[name]; return Array.isArray(list) ? list : [];});
    const columns = resolveTableColumns(definitions, saved);
    function save(next: ListColumn[]) {
        setSaved(next);
        if (!functionalAllowed()) return;
        try {window.localStorage.setItem(STORAGE_TABLE_COLUMNS, JSON.stringify({...readSaved(), [name]: next}));} catch { /* Blocked storage: the choice lives until a reload. */ }
    }
    return {columns, visible: columns.filter(column => column.visible), change: (next: TableColumn[]) => save(toSavedColumns(next)), reset: () => save([])};
}

// «Columns» in a table toolbar.
export function TableColumnsButton({columns, onChange, onReset}: {columns: TableColumn[]; onChange: (columns: TableColumn[]) => void; onReset: () => void}) {
    const t = useT()
    const move = (from: number, to: number) => onChange(moveColumn(columns, from, to));
    // Escape during a drag cancels the drag only; the popover stays open.
    const dragging = useRef(false);
    return <PopoverPrimitive.Root>
        <PopoverPrimitive.Trigger asChild>
            <button className="ib-btn event-manage-table__tool" type="button"><Columns3 size={16} aria-hidden="true" />{t("manage.table.columns.button")}</button>
        </PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content className="event-manage-table__popover" align="start" sideOffset={6} collisionPadding={12} aria-label={t("manage.table.columns.button")}
                onEscapeKeyDown={event => {if (dragging.current) event.preventDefault();}}>
                <div className="event-manage-table__popover-head"><strong>{t("manage.table.columns.title")}</strong></div>
                <Sortable ids={columns.map(column => column.key)} itemName={key => columns.find(column => column.key === key)?.label ?? key} onMove={move} onDragStateChange={value => {dragging.current = value;}}>
                    <ol className="event-manage-table__columns">{columns.map((column, index) => <ColumnRow key={column.key} columns={columns} index={index} move={move}
                        onVisibleChange={visible => onChange(columns.map(item => item.key === column.key ? {...item, visible} : item))} />)}</ol>
                </Sortable>
                <div className="event-manage-table__popover-foot"><button className="ib-btn ib-btn--sm" type="button" onClick={onReset}>{t("manage.table.columns.reset")}</button></div>
            </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>;
}

// A column row is a card dragged by its whole body (its buttons and checkbox excepted); the grip is the keyboard
// handle. Alt+ArrowUp/Down moves the card the focus is in.
function ColumnRow({columns, index, move, onVisibleChange}: {columns: TableColumn[]; index: number; move: (from: number, to: number) => void; onVisibleChange: (visible: boolean) => void}) {
    const t = useT()
    const column = columns[index];
    const movable = !column.locked;
    const sortable = useSortableItem(column.key, !movable);
    function onKeyDown(event: ReactKeyboardEvent<HTMLLIElement>) {
        if (!movable || sortable.dragging || !event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
        const target = event.key === "ArrowUp" ? index - 1 : index + 1;
        if (target < 0 || target >= columns.length || columns[target].locked) return;
        event.preventDefault();
        move(index, target);
    }
    return <li {...sortable.itemProps} {...(movable ? sortable.bodyProps : {})} className={movable ? "is-movable" : undefined} onKeyDown={onKeyDown}>
        {movable ? <EventTooltip content={t("manage.table.columns.drag")} silent>{() => <button type="button" className="event-manage-table__grip" {...sortable.handleProps} aria-label={t("manage.table.columns.dragNamed", {label: column.label})} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"><GripVertical size={16} aria-hidden="true" /></button>}</EventTooltip>
            : <span className="event-manage-table__grip is-disabled" aria-hidden="true"><GripVertical size={16} /></span>}
        <EventCheckbox className="event-manage-table__column-label" checked={column.visible} disabled={!!column.locked} label={column.label} onCheckedChange={onVisibleChange} />
        <span className="event-manage-table__column-move">
            <EventTooltip content={t("manage.table.columns.moveUp", {label: column.label})} silent>{() => <button className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.table.columns.moveUp", {label: column.label})} disabled={!movable || index === 0 || columns[index - 1]?.locked} onClick={() => move(index, index - 1)}><ArrowUp size={14} /></button>}</EventTooltip>
            <EventTooltip content={t("manage.table.columns.moveDown", {label: column.label})} silent>{() => <button className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.table.columns.moveDown", {label: column.label})} disabled={!movable || index === columns.length - 1} onClick={() => move(index, index + 1)}><ArrowDown size={14} /></button>}</EventTooltip>
        </span>
    </li>;
}
