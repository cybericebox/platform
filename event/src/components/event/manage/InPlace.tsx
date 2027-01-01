"use client";

import {unglue} from "@ui/i18n/shortWords";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type MutableRefObject} from "react";
import * as Popover from "@radix-ui/react-popover";
import {Braces, Plus} from "lucide-react";
import type {ContentVariableDefinition} from "@/components/event/content/variableCatalog";
import {useT} from "@/i18n/useT";
import {renderBadges, serializeBadges} from "./variableBadges";

// The line being written last: the variable of the bar above the block goes to its caret.
export type InPlaceTarget = MutableRefObject<((variable: ContentVariableDefinition) => void) | null>;
export const InPlaceContext = createContext<InPlaceTarget | null>(null);

// One line of a block written right on the page, in the type the page gives it.
export function InPlaceText({value, label, placeholder = label, catalog, disabled, onChange, onDone, maxLength}: {
    maxLength?: number;
    value: string; label: string; placeholder?: string; catalog: ContentVariableDefinition[]; disabled?: boolean;
    onDone?: () => void;
    onChange: (value: string, variable?: ContentVariableDefinition) => void;
}) {
    const ref = useRef<HTMLSpanElement>(null);
    const range = useRef<Range | null>(null);
    const targetRef = useContext(InPlaceContext);
    const labels = useMemo(() => Object.fromEntries(catalog.map(variable => [variable.name, variable.label])), [catalog]);
    useLayoutEffect(() => {
        const element = ref.current;
        if (element && serializeBadges(element) !== value) renderBadges(element, value, labels);
    }, [value, labels]);
    const remember = () => {
        const selection = window.getSelection();
        if (selection?.rangeCount && ref.current?.contains(selection.anchorNode)) range.current = selection.getRangeAt(0).cloneRange();
    };
    const emit = (variable?: ContentVariableDefinition) => {if (ref.current) onChange(serializeBadges(ref.current), variable);};
    function insert(variable: ContentVariableDefinition) {
        const element = ref.current;
        if (!element) return;
        const place = range.current && element.contains(range.current.startContainer) ? range.current : null;
        const piece = document.createElement("span");
        renderBadges(piece, `{{${variable.name}}}`, labels);
        const nodes = [...piece.childNodes];
        if (place) {
            place.deleteContents();
            for (const node of nodes) {place.insertNode(node); place.setStartAfter(node); place.collapse(true);}
        } else element.append(...nodes);
        emit(variable);
        element.focus();
    }
    const focus = () => {if (targetRef) targetRef.current = insert;};
    function paste(event: ClipboardEvent<HTMLSpanElement>) {
        event.preventDefault();
        const text = event.clipboardData.getData("text/plain").replace(/\s*\n\s*/g, " ");
        const selection = window.getSelection();
        if (!selection?.rangeCount) return;
        const place = selection.getRangeAt(0);
        place.deleteContents();
        const room = maxLength === undefined ? text.length : Math.max(0, maxLength - serializeBadges(event.currentTarget).length);
        place.insertNode(document.createTextNode(text.slice(0, room)));
        place.collapse(false);
        emit();
    }
    return <span ref={ref} className="event-in-place" role="textbox" aria-label={label} data-placeholder={placeholder} contentEditable={!disabled} suppressContentEditableWarning tabIndex={0}
        onFocus={focus} onInput={() => emit()} onBlur={() => {remember(); onDone?.();}} onKeyUp={remember} onMouseUp={remember} onPaste={paste}
        onBeforeInput={event => {
            if (maxLength !== undefined && serializeBadges(event.currentTarget).length >= maxLength && window.getSelection()?.isCollapsed) event.preventDefault();
        }}
        onKeyDown={event => {if (event.key === "Enter") event.preventDefault();}} />;
}

// The bar of a block whose texts are plain lines: only a variable can be put in.
export function InPlaceBar({catalog, target, missing, onAdd}: {catalog: ContentVariableDefinition[]; target: InPlaceTarget;
    // The optional texts the block does not have yet: each is asked for by name.
    missing: {field: string; label: string}[]; onAdd: (field: string) => void}) {
    const t = useT()
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const found = catalog.filter(variable => unglue(`${variable.label} ${variable.name}`).toLocaleLowerCase().includes(search.toLocaleLowerCase()));
    return <div className="event-in-place__bar" data-in-place-bar>
        {/* More than two would not stand in one line. */}
        {missing.length > 2
            ? <DropdownMenu.Root modal={false}>
                <DropdownMenu.Trigger asChild><button type="button" className="ib-btn" onMouseDown={event => event.preventDefault()}><Plus size={16} aria-hidden="true" /> {t("common.add")}</button></DropdownMenu.Trigger>
                <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={4} align="start" collisionPadding={8} onCloseAutoFocus={event => event.preventDefault()} data-in-place-bar>
                    {missing.map(item => <DropdownMenu.Item key={item.field} className="ib-listbox__opt" onSelect={() => onAdd(item.field)}>{item.label}</DropdownMenu.Item>)}
                </DropdownMenu.Content></DropdownMenu.Portal>
            </DropdownMenu.Root>
            : missing.map(item => <button key={item.field} type="button" className="ib-btn" onMouseDown={event => event.preventDefault()} onClick={() => onAdd(item.field)}><Plus size={16} aria-hidden="true" /> {item.label}</button>)}
        <Popover.Root open={open} onOpenChange={next => {setOpen(next); setSearch("");}} modal={false}>
            <Popover.Trigger asChild><button type="button" className="ib-icon-btn event-in-place__variable" aria-label={t("manage.editor.toolbar.insertVariable")} onMouseDown={event => event.preventDefault()}><Braces size={16} aria-hidden="true" /></button></Popover.Trigger>
            <Popover.Portal><Popover.Content className="event-content-editor__variable-menu" sideOffset={4} align="start" collisionPadding={8} onCloseAutoFocus={event => event.preventDefault()} data-in-place-bar>
                <input className="event-manage-input" value={search} onChange={event => setSearch(event.target.value)} placeholder={t("manage.blocks.variable.search")} aria-label={t("manage.blocks.variable.search")} />
                <div className="event-content-editor__variable-list">{found.map(variable => <button key={variable.name} type="button" onClick={() => {target.current?.(variable); setOpen(false);}}><strong>{variable.label}</strong><code>{variable.name}</code></button>)}</div>
            </Popover.Content></Popover.Portal>
        </Popover.Root>
    </div>;
}
