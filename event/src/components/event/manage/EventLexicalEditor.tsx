"use client";

import {ownEscape} from "@ui/controls/own-escape";
import {unglue} from "@ui/i18n/shortWords";
import { useLang, useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useCallback, useEffect, useRef, useState, type JSX} from "react";
import {createPortal} from "react-dom";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import {AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Braces, Code, Code2, Heading1, Heading2, Heading3, Heading4, Heading5, Heading6, Italic, Link2, List, ListOrdered, MoreHorizontal, Pilcrow, Quote, RemoveFormatting, Strikethrough, Underline} from "lucide-react";
import {$createParagraphNode, $createTextNode, $getRoot, $getSelection, $isRangeSelection, $isTextNode, $setSelection, COMMAND_PRIORITY_LOW, FORMAT_ELEMENT_COMMAND, FORMAT_TEXT_COMMAND, PASTE_COMMAND, SELECTION_CHANGE_COMMAND, TextNode, type BaseSelection, type EditorState, type LexicalEditor, type TextFormatType} from "lexical";
import {$createCodeNode, $isCodeNode, CodeNode} from "@lexical/code";
import {$createHeadingNode, $createQuoteNode, $isHeadingNode, $isQuoteNode, HeadingNode, QuoteNode} from "@lexical/rich-text";
import {$setBlocksType} from "@lexical/selection";
import {$isListNode, INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND, ListItemNode, ListNode, REMOVE_LIST_COMMAND} from "@lexical/list";
import {LinkNode, TOGGLE_LINK_COMMAND} from "@lexical/link";
import {$generateNodesFromMarkdownString, BOLD_ITALIC_STAR, BOLD_ITALIC_UNDERSCORE, BOLD_STAR, BOLD_UNDERSCORE, CODE, HEADING, INLINE_CODE, ITALIC_STAR, ITALIC_UNDERSCORE, LINK, ORDERED_LIST, QUOTE, STRIKETHROUGH, UNORDERED_LIST, type Transformer} from "@lexical/markdown";
import {LexicalComposer} from "@lexical/react/LexicalComposer";
import {useLexicalComposerContext} from "@lexical/react/LexicalComposerContext";
import {RichTextPlugin} from "@lexical/react/LexicalRichTextPlugin";
import {ContentEditable} from "@lexical/react/LexicalContentEditable";
import {LexicalErrorBoundary} from "@lexical/react/LexicalErrorBoundary";
import {OnChangePlugin} from "@lexical/react/LexicalOnChangePlugin";
import {HistoryPlugin} from "@lexical/react/LexicalHistoryPlugin";
import {ListPlugin} from "@lexical/react/LexicalListPlugin";
import {LinkPlugin} from "@lexical/react/LexicalLinkPlugin";
import type {ContentRichText} from "../content/richTextState";
import type {ContentVariableDefinition} from "../content/variableCatalog";
import {EventTooltip} from "../../ui/EventTooltip";
import {EventVariableNode, EventVariableProvider, $createEventVariableNode, $isEventVariableNode, $toggleSelectedEventVariableFormat} from "./EventVariableNode";
import {t} from "@/i18n/t";
import {useRovingToolbar} from "@ui/templates/editor/useRovingToolbar";
import {documentKey, type DocumentOrigin} from "@ui/templates/editor/documentOrigin";

export type EventRichTextEditorProps = {
    /** A short text: bold, italic, link and lists only. */
    minimal?: boolean;
    /** False: no list buttons and no lists from pasted text; a list already saved stays as it is. */
    lists?: boolean;
    value: ContentRichText | null;
    onChange: (value: ContentRichText) => void;
    variables: ContentVariableDefinition[];
    values: Record<string, string | number | boolean | null>;
    onInsertVariable?: (insert: (name: string) => void) => void;
    onEditLink?: (insert: (href: string) => void) => void;
    /** Where the bar stands instead of the head of the field. */
    toolbarHost?: HTMLElement | null;
    /** A bar for a narrow place: the rarer tools are under «⋯». */
    compact?: boolean;
    dateDisplays?: Record<string, {format: "date-time" | "date" | "time" | "short" | "custom"; pattern?: string}>;
    disabled?: boolean;
    placeholder?: string;
    ariaLabel?: string;
};

const theme = {
    paragraph: "event-lexical__paragraph",
    text: {bold: "event-lexical__bold", italic: "event-lexical__italic", underline: "event-lexical__underline", strikethrough: "event-lexical__strike", code: "event-lexical__inline-code"},
    heading: {h1: "event-lexical__h1", h2: "event-lexical__h2", h3: "event-lexical__h3", h4: "event-lexical__h4", h5: "event-lexical__h5", h6: "event-lexical__h6"},
    quote: "event-lexical__quote", code: "event-lexical__code",
    list: {ul: "event-lexical__ul", ol: "event-lexical__ol", listitem: "event-lexical__li"},
    link: "event-lexical__link",
};
export const eventRichTextNodes = [HeadingNode, QuoteNode, CodeNode, ListNode, ListItemNode, LinkNode, EventVariableNode];
export const eventRichTextTheme = theme;
export const MARKDOWN_TRANSFORMERS: Transformer[] = [HEADING, QUOTE, CODE, UNORDERED_LIST, ORDERED_LIST, INLINE_CODE, BOLD_ITALIC_STAR, BOLD_ITALIC_UNDERSCORE, BOLD_STAR, BOLD_UNDERSCORE, ITALIC_STAR, ITALIC_UNDERSCORE, STRIKETHROUGH, LINK];
const MARKDOWN_HINT = /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s?|```)|\*\*\S|__\S|~~\S|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)/;
function validHref(href: string) {
    if (!href || /[\\\r\n\t]/.test(href) || href.startsWith("//")) return false;
    if (href.startsWith("/") || href.startsWith("#")) return true;
    try {const url = new URL(href); return url.protocol === "https:" && !url.username && !url.password;} catch {return false;}
}
export function insertEventVariable(editor: LexicalEditor, selection: BaseSelection | null, name: string) {
    editor.update(() => {
        if (selection) $setSelection(selection.clone()); else $getRoot().selectEnd();
        const current = $getSelection();
        if ($isRangeSelection(current)) {
            const anchor = current.anchor.getNode();
            const formats = (["bold", "italic", "underline", "strikethrough", "code"] as TextFormatType[]).filter(format => current.hasFormat(format) || $isTextNode(anchor) && anchor.hasFormat(format));
            current.insertNodes([$createEventVariableNode(name, formats), $createTextNode(" ")]);
        } else {
            $getRoot().append($createParagraphNode().append($createEventVariableNode(name)));
        }
    });
}
function Sync({value, emittedRef, originRef}: {value: ContentRichText | null; emittedRef: React.RefObject<string | null>; originRef: React.RefObject<DocumentOrigin<ContentRichText | null>>}) {
    const [editor] = useLexicalComposerContext();
    useEffect(() => {
        const serialized = value ? JSON.stringify(value) : null;
        if (serialized === emittedRef.current) return;
        originRef.current = {key: documentKey(value), value};
        queueMicrotask(() => {
            try {
                if (serialized) {
                    const state = editor.parseEditorState(serialized);
                    emittedRef.current = JSON.stringify(state.toJSON());
                    originRef.current = {key: documentKey(state.toJSON()), value};
                    editor.setEditorState(state);
                } else {
                    editor.update(() => $getRoot().clear().append($createParagraphNode()));
                }
            } catch { /* Preserve editor if a malformed external value slips through. */ }
        });
    }, [editor, value, emittedRef, originRef]);
    return null;
}
function Editable({disabled}: {disabled: boolean}) {
    const [editor] = useLexicalComposerContext();
    useEffect(() => editor.setEditable(!disabled), [editor, disabled]);
    return null;
}
function MarkdownPaste({lists}: {lists: boolean}) {
    const [editor] = useLexicalComposerContext();
    useEffect(() => editor.registerCommand(PASTE_COMMAND, event => {
        const text = (event as ClipboardEvent).clipboardData?.getData("text/plain") ?? "";
        if (!MARKDOWN_HINT.test(text)) return false;
        event.preventDefault();
        editor.update(() => $getSelection()?.insertNodes($generateNodesFromMarkdownString(text.replace(/\r\n?/g, "\n"), lists ? MARKDOWN_TRANSFORMERS : MARKDOWN_TRANSFORMERS.filter(rule => rule !== UNORDERED_LIST && rule !== ORDERED_LIST))));
        return true;
    }, COMMAND_PRIORITY_LOW), [editor, lists]);
    return null;
}
function Tool({label, active = false, onClick, icon}: {label: string; active?: boolean; onClick: () => void; icon: JSX.Element}) {
    return <EventTooltip content={label}>{id => <button type="button" aria-label={label} aria-describedby={id} aria-pressed={active} className={`event-lexical__tool${active ? " is-active" : ""}`} onMouseDown={event => event.preventDefault()} onClick={onClick}>{icon}</button>}</EventTooltip>;
}
function Menu({label, icon, options, onSelect, onOpen}: {label: string; icon: JSX.Element; options: {value: string; label: string; icon: JSX.Element}[]; onSelect: (value: string) => void; onOpen: () => void}) {
    return <Dropdown.Root modal={false}><Dropdown.Trigger asChild><button type="button" aria-label={label} className="event-lexical__tool" onPointerDown={onOpen} onMouseDown={event => event.preventDefault()}>{icon}</button></Dropdown.Trigger>
        <Dropdown.Portal><Dropdown.Content className="ib-listbox event-lexical__menu" sideOffset={5} align="start" collisionPadding={12} onCloseAutoFocus={event => event.preventDefault()}>{options.map(option => <Dropdown.Item key={option.value} className="ib-listbox__opt" onSelect={() => onSelect(option.value)}>{option.icon}{option.label}</Dropdown.Item>)}</Dropdown.Content></Dropdown.Portal>
    </Dropdown.Root>;
}
function Toolbar({variables, onInsertVariable, onEditLink, minimal, lists, compact}: Pick<EventRichTextEditorProps, "variables" | "onInsertVariable" | "onEditLink" | "minimal" | "lists" | "compact">) {
    const t = useT()
    const [editor] = useLexicalComposerContext();
    const [formats, setFormats] = useState<Set<string>>(new Set());
    const [block, setBlock] = useState("paragraph");
    const [alignment, setAlignment] = useState("left");
    const toolbarRef = useRef<HTMLDivElement>(null);
    useRovingToolbar(toolbarRef);
    const [linkOpen, setLinkOpen] = useState(false);
    const [link, setLink] = useState("");
    const [variableOpen, setVariableOpen] = useState(false);
    const [search, setSearch] = useState("");
    const saved = useRef<BaseSelection | null>(null);
    const remember = () => editor.getEditorState().read(() => {saved.current = $getSelection()?.clone() ?? null;});
    const restore = (action: () => void) => {const selection = saved.current; if (selection) editor.update(() => $setSelection(selection.clone()), {discrete: true}); action(); editor.focus();};
    useEffect(() => editor.registerCommand(SELECTION_CHANGE_COMMAND, () => {
        editor.getEditorState().read(() => {
            const selection = $getSelection();
            if (!selection) return;
            const variable = selection.getNodes().find($isEventVariableNode);
            if (variable && !$isRangeSelection(selection)) {setFormats(new Set(variable.getFormats())); return;}
            if (!$isRangeSelection(selection)) return;
            setFormats(new Set((["bold", "italic", "underline", "strikethrough", "code"] as TextFormatType[]).filter(format => selection.hasFormat(format))));
            const anchor = selection.anchor.getNode();
            const top = anchor.getKey() === "root" ? anchor : anchor.getTopLevelElementOrThrow();
            if ($isHeadingNode(top)) setBlock(top.getTag());
            else if ($isQuoteNode(top)) setBlock("quote");
            else if ($isCodeNode(top)) setBlock("code");
            else if ($isListNode(top)) setBlock(top.getListType() === "number" ? "ol" : "ul");
            else setBlock("paragraph");
            const format = "getFormat" in top ? (top as {getFormat: () => number}).getFormat() : 0;
            setAlignment(({1: "left", 2: "center", 3: "right", 4: "justify"} as Record<number, string>)[format] ?? "left");
        });
        return false;
    }, COMMAND_PRIORITY_LOW), [editor]);
    const formatText = (format: TextFormatType) => editor.update(() => {
        const changed = $toggleSelectedEventVariableFormat(format);
        if (!changed || $isRangeSelection($getSelection())) editor.dispatchCommand(FORMAT_TEXT_COMMAND, format);
    });
    const formatBlock = (type: string) => editor.update(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return;
        if (type === "paragraph") $setBlocksType(selection, () => $createParagraphNode());
        else if (type === "quote") $setBlocksType(selection, () => $createQuoteNode());
        else if (type === "code") $setBlocksType(selection, () => $createCodeNode());
        else if (/^h[1-6]$/.test(type)) $setBlocksType(selection, () => $createHeadingNode(type as "h1" | "h2" | "h3" | "h4" | "h5" | "h6"));
    });
    const list = (type: "ol" | "ul") => editor.dispatchCommand(block === type ? REMOVE_LIST_COMMAND : type === "ol" ? INSERT_ORDERED_LIST_COMMAND : INSERT_UNORDERED_LIST_COMMAND, undefined);
    const clear = () => editor.update(() => {const selection = $getSelection(); if ($isRangeSelection(selection)) selection.getNodes().forEach(node => {if (node instanceof TextNode) node.setFormat(0); else if ($isEventVariableNode(node)) node.setFormats([]);});});
    const insertVar = (name: string) => {insertEventVariable(editor, saved.current, name); setVariableOpen(false); setSearch(""); editor.focus();};
    const insertLink = (href: string) => {if (!validHref(href)) return; restore(() => editor.dispatchCommand(TOGGLE_LINK_COMMAND, href)); setLinkOpen(false); setLink("");};
    const headingOptions = [{value: "h1", label: t("manage.editor.toolbar.heading1"), icon: <Heading1 size={16} />}, {value: "h2", label: t("manage.editor.toolbar.heading2"), icon: <Heading2 size={16} />}, {value: "h3", label: t("manage.editor.toolbar.heading3"), icon: <Heading3 size={16} />}, {value: "h4", label: t("manage.editor.toolbar.heading4"), icon: <Heading4 size={16} />}, {value: "h5", label: t("manage.editor.toolbar.heading5"), icon: <Heading5 size={16} />}, {value: "h6", label: t("manage.editor.toolbar.heading6"), icon: <Heading6 size={16} />}];
    const alignmentOptions = [{value: "left", label: t("manage.editor.toolbar.alignLeft"), icon: <AlignLeft size={16} />}, {value: "center", label: t("manage.editor.toolbar.alignCenter"), icon: <AlignCenter size={16} />}, {value: "right", label: t("manage.editor.toolbar.alignRight"), icon: <AlignRight size={16} />}, {value: "justify", label: t("manage.editor.toolbar.alignJustify"), icon: <AlignJustify size={16} />}];
    const AlignIcon = ({left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify} as const)[alignment as "left" | "center" | "right" | "justify"] ?? AlignLeft;
    const moreOptions = [{value: "strikethrough", label: t("manage.editor.toolbar.strikethrough"), icon: <Strikethrough size={16} />}, {value: "quote", label: t("manage.editor.toolbar.quote"), icon: <Quote size={16} />},
        {value: "code", label: t("manage.editor.toolbar.codeBlock"), icon: <Code2 size={16} />}, {value: "inlineCode", label: t("manage.editor.toolbar.inlineCode"), icon: <Code size={16} />}, {value: "clear", label: t("manage.editor.toolbar.clear"), icon: <RemoveFormatting size={16} />}];
    return <div className="event-lexical__toolbar-wrap"><div className="event-lexical__toolbar" role="toolbar" aria-label={t("manage.editor.toolbar.label")} ref={toolbarRef}>
        <span className="event-lexical__group"><Tool label={t("manage.editor.toolbar.bold")} active={formats.has("bold")} onClick={() => formatText("bold")} icon={<Bold size={16} />} /><Tool label={t("manage.editor.toolbar.italic")} active={formats.has("italic")} onClick={() => formatText("italic")} icon={<Italic size={16} />} />{!minimal && <><Tool label={t("manage.editor.toolbar.underline")} active={formats.has("underline")} onClick={() => formatText("underline")} icon={<Underline size={16} />} />{!compact && <Tool label={t("manage.editor.toolbar.strikethrough")} active={formats.has("strikethrough")} onClick={() => formatText("strikethrough")} icon={<Strikethrough size={16} />} />}</>}</span>
        {!minimal && <span className="event-lexical__group"><Menu label={t("manage.editor.toolbar.heading")} icon={<Heading1 size={16} />} options={headingOptions} onOpen={remember} onSelect={value => restore(() => formatBlock(value))} /><Tool label={t("manage.editor.toolbar.paragraph")} active={block === "paragraph"} onClick={() => formatBlock("paragraph")} icon={<Pilcrow size={16} />} /></span>}
        {!minimal && <span className="event-lexical__group"><Menu label={t("manage.editor.toolbar.alignment")} icon={<AlignIcon size={16} />} options={alignmentOptions} onOpen={remember} onSelect={value => restore(() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, value as "left" | "center" | "right" | "justify"))} /></span>}
        {lists && <span className="event-lexical__group"><Tool label={t("manage.editor.toolbar.bulletList")} active={block === "ul"} onClick={() => list("ul")} icon={<List size={16} />} /><Tool label={t("manage.editor.toolbar.numberedList")} active={block === "ol"} onClick={() => list("ol")} icon={<ListOrdered size={16} />} /></span>}
        {!minimal && !compact && <span className="event-lexical__group"><Tool label={t("manage.editor.toolbar.quote")} active={block === "quote"} onClick={() => formatBlock(block === "quote" ? "paragraph" : "quote")} icon={<Quote size={16} />} /><Tool label={t("manage.editor.toolbar.codeBlock")} active={block === "code"} onClick={() => formatBlock(block === "code" ? "paragraph" : "code")} icon={<Code2 size={16} />} /><Tool label={t("manage.editor.toolbar.inlineCode")} active={formats.has("code")} onClick={() => formatText("code")} icon={<Code size={16} />} /></span>}
        <span className="event-lexical__group"><Tool label={t("manage.editor.toolbar.link")} active={linkOpen} onClick={() => {remember(); if (onEditLink) onEditLink(insertLink); else setLinkOpen(!linkOpen);}} icon={<Link2 size={16} />} /></span>
        {!minimal && !compact && <span className="event-lexical__group"><Tool label={t("manage.editor.toolbar.clear")} onClick={clear} icon={<RemoveFormatting size={16} />} /></span>}
        {!minimal && compact && <span className="event-lexical__group"><Menu label={t("manage.editor.toolbar.more")} icon={<MoreHorizontal size={16} />} options={moreOptions} onOpen={remember} onSelect={value => restore(() => {
            if (value === "strikethrough") formatText("strikethrough");
            else if (value === "inlineCode") formatText("code");
            else if (value === "clear") clear();
            else formatBlock(block === value ? "paragraph" : value);
        })} /></span>}
        {(variables.length > 0 || onInsertVariable) && <span className="event-lexical__group event-lexical__group--end"><Tool label={t("manage.editor.toolbar.insertVariable")} active={variableOpen} onClick={() => {remember(); if (onInsertVariable) onInsertVariable(insertVar); else setVariableOpen(!variableOpen);}} icon={<Braces size={16} />} /></span>}
    </div>
    {linkOpen && <div {...ownEscape} className="event-lexical__link-input" onKeyDown={event => {if (event.key === "Escape") {setLinkOpen(false); setLink(""); editor.focus();}}}><input aria-label={t("manage.editor.linkAddress")} value={link} placeholder={t("manage.editor.linkPlaceholder")} onChange={event => setLink(event.target.value)} onKeyDown={event => {if (event.key === "Enter") insertLink(link);}} /><button type="button" disabled={!validHref(link)} onClick={() => insertLink(link)}>{t("common.add")}</button></div>}
    {variableOpen && !onInsertVariable && <div {...ownEscape} className="event-lexical__picker" onKeyDown={event => {if (event.key === "Escape") {setVariableOpen(false); setSearch(""); editor.focus();}}}><input aria-label={t("manage.editor.findVariable")} placeholder={t("manage.editor.findVariable")} value={search} onChange={event => setSearch(event.target.value)} />{variables.filter(variable => unglue(`${variable.label} ${variable.name}`).toLocaleLowerCase(getLocale()).includes(search.toLocaleLowerCase(getLocale()))).map(variable => <button type="button" key={variable.name} onClick={() => insertVar(variable.name)}><strong>{variable.label}</strong><code>{variable.name}</code></button>)}</div>}
    </div>;
}
export function EventRichTextEditor({value, onChange, variables, values, onInsertVariable, onEditLink, dateDisplays, disabled = false, placeholder = t("manage.editor.placeholder"), ariaLabel, minimal, lists = true, toolbarHost, compact}: EventRichTextEditorProps) {
    useLang()
    const emittedRef = useRef<string | null>(null);
    const origin = useRef<DocumentOrigin<ContentRichText | null>>({key: documentKey(value), value});
    const handleChange = useCallback((state: EditorState) => {
        const written = state.toJSON() as unknown as ContentRichText;
        // Back to what was given: hand the given document back, so nothing counts as changed.
        if (JSON.stringify(written) === emittedRef.current) return;
        const next = origin.current.value && documentKey(written) === origin.current.key ? origin.current.value : written;
        const serialized = JSON.stringify(next);
        if (serialized !== emittedRef.current) {emittedRef.current = serialized; onChange(next);}
    }, [onChange]);
    const labels = Object.fromEntries(variables.map(variable => [variable.name, variable.label]));
    const bar = <Toolbar variables={variables} onInsertVariable={onInsertVariable} onEditLink={onEditLink} minimal={minimal} lists={lists} compact={compact} />;
    return <EventVariableProvider values={values} labels={labels} dateDisplays={dateDisplays}><LexicalComposer initialConfig={{namespace: "EventRichTextEditor", theme, nodes: eventRichTextNodes, editable: !disabled, onError: error => {throw error;}}}>
        <div className="event-lexical">{!disabled && (toolbarHost ? createPortal(bar, toolbarHost) : bar)}
            <div className="event-lexical__body"><RichTextPlugin contentEditable={<div className="event-lexical__content"><ContentEditable className="event-lexical__editor" role="textbox" aria-label={ariaLabel} aria-placeholder={placeholder} placeholder={<span className="event-lexical__placeholder">{placeholder}</span>} /></div>} ErrorBoundary={LexicalErrorBoundary} /></div>
            <OnChangePlugin onChange={handleChange} ignoreSelectionChange /><HistoryPlugin /><ListPlugin /><LinkPlugin /><MarkdownPaste lists={lists} /><Editable disabled={disabled} /><Sync value={value} emittedRef={emittedRef} originRef={origin} />
        </div>
    </LexicalComposer></EventVariableProvider>;
}
