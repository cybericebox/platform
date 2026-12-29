"use client";

import {HoverTooltip} from "@ui/controls/hover-tooltip";
import { useT } from "@/i18n/useT"
import {useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode} from "react";
import {Monitor, Plus, Smartphone, Check} from "lucide-react";
import {EventRichTextField} from "./EventRichTextField";
import {InPlaceBar, InPlaceContext, InPlaceText} from "./InPlace";
import {changeBlockField, withBinding, writtenOnPage} from "./PageBlockEditor";
import {updateBlockRichText} from "./richTextBlockUpdate";
import {emptyRichText} from "@/components/event/content/richTextState";
import {insertableContentVariable} from "@/components/event/content/variableCatalog";
import {createPortal} from "react-dom";
import {useMediaQuery} from "@/utils/useMediaQuery";
import toast from "react-hot-toast";
import {blockElementID, ContentBlocks, contentBlockVisible, type EditableField} from "@/components/event/content/ContentBlocks";
import type {ContentBlock, ContentDocument, ContentValue, PageBlockType} from "@/types/eventContent";
import type {ContentVariableDefinition} from "@/components/event/content/variableCatalog";
import {PageBlockEditor} from "./PageBlockEditor";
import {PageBlockRow} from "./PageBlockRow";
import {BlockPicker} from "./BlockPicker";
import {PanelSwitch} from "./SidePanel";
import {blockPalette, createPageBlock, duplicatePageBlock} from "./blockPalette";
import {blockValidationIndex, landingProblems, ownSentence} from "./validatePageBlocks";
import {EditedDocumentContext} from "./useEventLinkOptions";
import {currentPreviewPhase, defaultPreviewRegistration, previewPageAccess, previewPhases, previewRegistrations, previewValues, previewViewers, type PreviewPhase, type PreviewRegistration, type PreviewViewer} from "./previewScenario";
import {EmptyState} from "@/components/ui/EmptyState";
import {Sortable} from "@/components/ui/Sortable";
import {moveItem} from "@/components/ui/sortableOrder";
import {EventSelect} from "@/components/ui/EventSelect";
import {isTextPage, PageSheet} from "../content/PageSheet";

const undoMilliseconds = 6000;

// The texts of a block that may be left out.
function optionalFields(block: ContentBlock): EditableField[] {
    if (block.type === "hero") return ["by", "kicker", "note"];
    if (block.type === "cta" || block.type === "countdown") return ["title", "text"];
    if (block.type === "banner" || block.type === "results") return ["title"];
    if (block.type === "partners") return ["title", "sub", "text"];
    return ["facts", "timeline", "doc", "faq"].includes(block.type) ? ["title", "sub"] : [];
}

// Whose settings stand in the right column.
export type BuilderSide = "block" | "page";

/**
 * The block list, live preview and settings shared by the landing and page
 * editors: the blocks, the preview, and the settings of the chosen block or,
 * where the page has them, of the page. The preview renders the edited draft; its viewer and phase switches
 * change only preview variables, never data.
 */
export function BlockStackEditor({editorKey, eventID, coverImage, document, catalog, values, validation, canEdit, landing = false, pageVisibility = 0, confirmButton, confirmWords, confirmAgreed, agreedWords, confirmState = "waiting", confirmAlign = "left", previewTitle, previewClassName, pageSettings, pageOnPhoneOnly = false, side = "block", onSideChange, onChange}: {
    editorKey: string;
    eventID: string;
    coverImage: string;
    document: ContentDocument;
    catalog: ContentVariableDefinition[];
    values: Record<string, ContentValue>;
    validation: string | null;
    canEdit: boolean;
    landing?: boolean;
    /** The agree button at the foot of an obligatory page, as participants see it; none: no button. */
    confirmButton?: string;
    /** The words of that button as the organiser wrote them, to be written right on it; absent: they cannot be changed. */
    confirmWords?: {value: string; max: number; onChange: (value: string) => void; onDone?: () => void};
    /** The same button once the person agreed: its text and words; «Редагування» shows the state in `confirmState`. */
    confirmAgreed?: string;
    agreedWords?: {value: string; max: number; onChange: (value: string) => void; onDone?: () => void};
    confirmState?: "waiting" | "agreed";
    /** Where that button stands at the foot of the page. */
    confirmAlign?: "left" | "center" | "right";
    pageVisibility?: 0 | 1 | 2;
    previewTitle: string;
    previewClassName?: string;
    pageSettings?: ReactNode;
    // The page's tab holds only what a wide screen shows elsewhere.
    pageOnPhoneOnly?: boolean;
    side?: BuilderSide;
    onSideChange?: (side: BuilderSide) => void;
    onChange: (update: (document: ContentDocument) => ContentDocument) => void;
}) {
    const t = useT()
    const [selected, setSelected] = useState<{key: string; blockID: string} | null>(null);
    const [picking, setPicking] = useState(false);
    const [shownError, setShownError] = useState("");
    // An obligatory page is shown as the participant sees it, with its button, until the organiser picks a viewer.
    const [pickedViewer, setViewer] = useState<PreviewViewer | null>(null);
    const [previewAgreed, setPreviewAgreed] = useState(false);
    // A page is read inside the site's frame by whoever takes part; the landing is met by a guest.
    const viewer: PreviewViewer = pickedViewer ?? (landing ? "guest" : pageVisibility === 2 ? "moderator" : "participant");
    const [phase, setPhase] = useState<PreviewPhase | null>(null);
    // null follows the phase's registration window; reset on every phase change.
    const [registration, setRegistration] = useState<PreviewRegistration | null>(null);
    const [narrow, setNarrow] = useState(false);
    const previewRef = useRef<HTMLDivElement>(null);
    // «Редагування» writes the page; «Перегляд» shows it as people will see it.
    const [mode, setMode] = useState<"edit" | "preview">("edit");
    const editing = mode === "edit";
    const [sheet, setSheet] = useState(false);
    // The chosen block is being written: its texts are editors.
    const [writing, setWriting] = useState(false);
    const target = useRef<((variable: ContentVariableDefinition) => void) | null>(null);
    // The bar of the writing stands in the row of the switch, so no room is kept for it on the page and nothing
    // moves; a phone keeps it over its keyboard.
    const phone = useMediaQuery("(max-width: 767px)", false);
    const [dock, setDock] = useState<HTMLElement | null>(null);
    // The optional texts in sight: those the block had when the writing began and those asked for since.
    const [open, setOpen] = useState<{block: string | null; fields: EditableField[]; focus?: EditableField}>({block: null, fields: []});
    // Where the page was pressed: the caret goes there once the editors stand.
    const pressed = useRef<{x: number; y: number} | null>(null);
    const selectedBlockID = selected?.key === editorKey && document.blocks.some(block => block.id === selected.blockID) ? selected.blockID : null;
    const blockOrder = document.blocks.map(block => block.id).join("|");
    const problems = validation ? landingProblems(document, catalog, coverImage) : [];
    const invalidBlockIndex = blockValidationIndex(validation);
    // A block with a new validation error is chosen once; the author may leave it
    // and its red outline stays as the indicator.
    const invalidBlockID = invalidBlockIndex === null ? undefined : document.blocks[invalidBlockIndex]?.id;
    const errorKey = invalidBlockID ? `${editorKey}|${invalidBlockID}|${validation}` : "";
    if (errorKey !== shownError) {
        setShownError(errorKey);
        if (invalidBlockID) setSelected({key: editorKey, blockID: invalidBlockID});
    }
    useEffect(() => {
        if (errorKey) onSideChange?.("block");
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each new error
    }, [errorKey]);
    // Nothing chosen yet: the settings are those of the first block.
    const editedIndex = Math.max(0, document.blocks.findIndex(block => block.id === selectedBlockID));
    const editedBlock = document.blocks[editedIndex];
    const shownSide: BuilderSide = pageSettings ? side : "block";
    const sideID = useId();
    const activePhase = phase ?? currentPreviewPhase(values);
    const activeRegistration = activePhase === "after" ? "closed" : registration ?? defaultPreviewRegistration(values, activePhase);
    const shownValues = useMemo(() => previewValues(values, activePhase, viewer, activeRegistration), [values, activePhase, viewer, activeRegistration]);
    const selectedBlock = document.blocks.find(block => block.id === selectedBlockID);
    const selectedHidden = selectedBlock ? !contentBlockVisible(selectedBlock, shownValues) : false;
    const accessNotice = previewPageAccess(pageVisibility, viewer);
    const edited = useMemo(() => ({document, landing}), [document, landing]);

    useEffect(() => {
        // A block pressed on the page is in sight already; one chosen in the list is brought there, with room for its bar.
        if (!selectedBlockID || !previewRef.current || pressed.current) return;
        const container = previewRef.current;
        const target = container.querySelector<HTMLElement>("[data-preview-selected]");
        if (!target) return;
        container.scrollTo({top: container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top - 20, behavior: "smooth"});
    }, [selectedBlockID, blockOrder]);

    const written = editing && canEdit && writing ? selectedBlockID : null;
    const writtenBlock = document.blocks.find(block => block.id === written);
    if (open.block !== written) setOpen({block: written, fields: writtenBlock ? optionalFields(writtenBlock).filter(field => !!writtenBlock[field as "title"]) : []});
    const missing = writtenBlock ? optionalFields(writtenBlock).filter(field => !open.fields.includes(field) && !writtenBlock[field as "title"]) : [];
    const barHost = written && !phone ? dock : null;

    useEffect(() => {
        if (!open.focus) return;
        previewRef.current?.querySelector<HTMLElement>(`[aria-label="${t(`manage.blocks.write.${open.focus.replace(":", ".")}`)}"]`)?.focus();
    }, [open.focus, t]);
    // While writing, the page is drawn for its usual reader: the choice of the viewer and the moment belongs to «Перегляд».
    const editPhase = currentPreviewPhase(values);
    const editValues = useMemo(() => previewValues(values, editPhase, landing ? "guest" : "participant", defaultPreviewRegistration(values, editPhase)), [values, editPhase, landing]);
    const variables = catalog.filter(insertableContentVariable);
    // The page stands as the site shows it: a text page on its sheet, else signed in it is the frame's column.
    const framed = !landing && (editing || viewer !== "guest");
    const textPage = !landing && isTextPage(document);

    // Escape and a press elsewhere end the writing; what was typed stays.
    useEffect(() => {
        if (!editing || !selectedBlockID) return;
        function key(event: KeyboardEvent) {
            if (event.key !== "Escape" || event.defaultPrevented || window.document.querySelector("[data-radix-popper-content-wrapper]")) return;
            if (writing) {(window.document.activeElement as HTMLElement | null)?.blur(); setWriting(false);}
            else setSelected(null);
        }
        function press(event: PointerEvent) {
            const place = event.target as Element;
            if (!place.closest(".event-manage-content__preview, .event-page-side, .event-content-editor, [data-radix-popper-content-wrapper], [data-in-place-bar], [role=dialog]")) setWriting(false);
        }
        window.addEventListener("keydown", key);
        window.addEventListener("pointerdown", press, true);
        return () => {window.removeEventListener("keydown", key); window.removeEventListener("pointerdown", press, true);};
    }, [editing, writing, selectedBlockID]);

    useEffect(() => {
        const screen = window.visualViewport;
        if (!written || !screen) return;
        const place = () => window.document.documentElement.style.setProperty("--ib-keyboard", `${Math.max(0, window.innerHeight - screen.height - screen.offsetTop)}px`);
        place();
        screen.addEventListener("resize", place);
        screen.addEventListener("scroll", place);
        return () => {screen.removeEventListener("resize", place); screen.removeEventListener("scroll", place); window.document.documentElement.style.removeProperty("--ib-keyboard");};
    }, [written]);

    useEffect(() => {
        const point = pressed.current;
        if (!written || !point) return;
        pressed.current = null;
        // The rich editor mounts a frame later than the page.
        const frame = requestAnimationFrame(() => requestAnimationFrame(() => {
            const field = window.document.elementFromPoint?.(point.x, point.y)?.closest<HTMLElement>("[contenteditable=true]");
            if (!field) return;
            field.focus();
            const range = window.document.caretRangeFromPoint?.(point.x, point.y);
            if (range && field.contains(range.startContainer)) {const chosen = window.getSelection(); chosen?.removeAllRanges(); chosen?.addRange(range);}
        }));
        return () => cancelAnimationFrame(frame);
    }, [written]);

    function pressPage(event: MouseEvent<HTMLDivElement>) {
        const place = event.target as Element;
        if (!editing || place.closest("[data-in-place-bar], .event-lexical__toolbar-wrap, .event-rich-text-field__link")) return;
        // A link or a button of the page is written here, not followed.
        if (place.closest("a, .ib-btn")) event.preventDefault();
        const section = place.closest(".ib-block");
        const block = section && document.blocks.find(item => blockElementID(item) === section.id);
        if (!block) {setWriting(false); return;}
        if (block.id === written) return;
        pressed.current = {x: event.clientX, y: event.clientY};
        select(block.id);
    }

    function writeField(block: ContentBlock, field: EditableField) {
        const label = t(`manage.blocks.write.${field.replace(":", ".")}`);
        if (field === "richText") return <div className="event-rich-text-view"><EventRichTextField bare compact toolbarHost={barHost} placeholder={t("manage.blocks.write.ghost")} eventID={eventID} label={label} value={block.richText ?? emptyRichText()} disabled={!canEdit} catalog={catalog} values={editValues} dateDisplays={block.dateDisplays?.richText}
            onChange={value => updateBlock(block.id, current => updateBlockRichText(current, field, value, catalog))} /></div>;
        const value = field === "action:label" ? block.action?.label : field === "secondaryAction:label" ? block.secondaryAction?.label : block[field];
        return <InPlaceText value={value ?? ""} label={label} catalog={variables} disabled={!canEdit}
            onChange={(next, variable) => updateBlock(block.id, current => changeBlockField(variable ? withBinding(current, variable) : current, field, next))} />;
    }
    const problemOf = (blockID: string) => {
        const index = document.blocks.findIndex(block => block.id === blockID);
        const found = problems.find(problem => problem.index === index && (!problem.field || writtenOnPage(problem.field)))?.message ?? (invalidBlockIndex === index ? validation ?? undefined : undefined);
        return ownSentence(found);
    };

    function select(blockID: string) {
        setWriting(true);
        setSelected({key: editorKey, blockID});
        onSideChange?.("block");
    }
    function updateBlock(blockID: string, value: ContentBlock | ((current: ContentBlock) => ContentBlock)) {
        onChange(current => ({blocks: current.blocks.map(block => block.id === blockID ? typeof value === "function" ? value(block) : value : block)}));
    }
    function moveBlock(from: number, to: number) {
        onChange(current => ({blocks: moveItem(current.blocks, from, to)}));
    }
    function insertAfter(block: ContentBlock, predecessorID: string | null) {
        onChange(current => {
            const blocks = [...current.blocks];
            const index = predecessorID ? blocks.findIndex(item => item.id === predecessorID) : -1;
            blocks.splice(index < 0 ? blocks.length : index + 1, 0, block);
            return {blocks};
        });
        select(block.id);
    }
    function addBlock(type: PageBlockType, patch: Partial<ContentBlock>) {
        const created = {...createPageBlock(type, landing), ...patch};
        insertAfter(type === "banner" && !coverImage ? {...created, imageSource: "custom"} : created, selectedBlockID);
    }
    function duplicateBlock(block: ContentBlock) {
        insertAfter(duplicatePageBlock(block), block.id);
        toast.success(t("manage.blocks.toast.duplicated"));
    }
    // Delete without a confirmation dialog: the toast offers to restore the block.
    function deleteBlock(block: ContentBlock, index: number) {
        onChange(current => ({blocks: current.blocks.filter(item => item.id !== block.id)}));
        const next = document.blocks[index + 1] ?? document.blocks[index - 1];
        if (next && editedBlock?.id === block.id) setSelected({key: editorKey, blockID: next.id});
        toast(item => <span className="event-undo-toast"><span>{t("manage.blocks.toast.deleted")}</span><button className="ib-btn ib-btn--sm" type="button" onClick={() => {
            onChange(current => {
                if (current.blocks.some(existing => existing.id === block.id)) return current;
                const blocks = [...current.blocks];
                blocks.splice(Math.min(index, blocks.length), 0, block);
                return {blocks};
            });
            select(block.id);
            toast.dismiss(item.id);
        }}>{t("common.restore")}</button></span>, {id: `undo-${block.id}`, duration: undoMilliseconds});
    }

    const palette = blockPalette().filter(item => (item.type !== "hero" || !document.blocks.some(block => block.type === "hero")) && (item.type !== "results" || !landing));
    const addMenu = <button type="button" className="ib-btn" aria-haspopup="dialog" onClick={() => setPicking(true)}><Plus size={16} aria-hidden="true" /> {t("manage.blocks.stack.add")}</button>;

    const page = <>{document.blocks.length === 0 && <div className="event-preview-empty"><EmptyState picture="cards" message={t("manage.blocks.stack.emptyMessage")} /></div>}<ContentBlocks document={document} variables={editing ? editValues : shownValues} title={previewTitle} selectedBlockId={written ?? undefined} coverImage={coverImage} eventID={eventID} preview previewViewer={editing ? "guest" : viewer}
                        editing={editing ? {
                            blockID: written,
                            field: field => writtenBlock && writeField(writtenBlock, field),
                            shows: field => open.fields.includes(field),
                            before: blockID => {
                                if (blockID !== written || writtenBlock?.type === "text" || !canEdit) return null;
                                const bar = <InPlaceBar catalog={variables} target={target} missing={missing.map(field => ({field, label: t(`manage.blocks.write.${field.replace(":", ".")}`)}))}
                                    onAdd={field => setOpen(current => ({...current, fields: [...current.fields, field as EditableField], focus: field as EditableField}))} />;
                                return barHost ? createPortal(bar, barHost) : <div className="event-in-place__anchor">{bar}</div>;
                            },
                            after: blockID => {const message = problemOf(blockID); return message ? <p className="event-content-editor__field-error event-in-place__error" role="alert">{message}</p> : null;},
                        } : undefined} /></>;
    // Only a participant is asked: a guest and the staff see no button on the real page.
    const strip = confirmButton && (editing || viewer === "participant") && <div className={`event-confirm is-${confirmAlign}`}>{confirmAgreed !== undefined && (editing ? confirmState === "agreed" : previewAgreed)
                        ? <><span key="agreed" className="ib-btn event-confirm__agreed" data-in-place-bar={editing || undefined}><Check size={16} aria-hidden="true" />{editing && agreedWords && canEdit
                            ? <InPlaceText value={agreedWords.value} label={t("manage.agreement.agreedButton")} placeholder={t("challenges.agreed")} catalog={[]} maxLength={agreedWords.max} onDone={agreedWords.onDone} onChange={agreedWords.onChange} />
                            : confirmAgreed}</span><span className="ib-btn ib-btn--primary">{t("content.page.openTasks")}</span></>
                        : editing && confirmWords && canEdit
                        ? <span key="words" className="ib-btn ib-btn--primary" data-in-place-bar><InPlaceText value={confirmWords.value} label={t("manage.agreement.button")} placeholder={t("challenges.confirm")} catalog={[]} maxLength={confirmWords.max} onDone={confirmWords.onDone}
                            onChange={confirmWords.onChange} /></span>
                        : <span key="button" className="ib-btn ib-btn--primary">{confirmButton}</span>}</div>;
    return <EditedDocumentContext.Provider value={edited}><div className={`event-manage-content__layout ${editing ? "is-editing" : "is-previewing"}${sheet ? " is-sheet" : ""}${written ? " has-writing" : ""}`}>
        <div className="event-content-editor" hidden={!editing}>
            <h2 className="event-page-builder__title">{t("manage.blocks.list.title")}</h2>
            {document.blocks.length === 0 && <div className="event-content-editor__empty"><EmptyState picture="cards" message={t("manage.blocks.stack.emptyMessage")} action={canEdit ? addMenu : undefined} /></div>}
            <Sortable ids={document.blocks.map(block => block.id)} itemName={id => {const type = document.blocks.find(block => block.id === id)?.type; return blockPalette().find(item => item.type === type)?.label ?? type ?? "";}} onMove={(from, to) => {moveBlock(from, to); select(document.blocks[from].id);}}>
            <div className="event-content-editor__stack">{document.blocks.map((block, index) => <PageBlockRow key={block.id} block={block} index={index} count={document.blocks.length} values={values} conditional={!!block.visibility?.length || block.type === "countdown" && !!(block.showFromSource && block.showFromSource !== "none" || block.hideAfterFinish)} canEdit={canEdit} selected={shownSide === "block" && editedBlock?.id === block.id} invalid={invalidBlockIndex === index || problems.some(problem => problem.index === index)}
                onSelect={() => select(block.id)} onMove={direction => moveBlock(index, index + direction)} onDuplicate={() => duplicateBlock(block)} onDelete={() => deleteBlock(block, index)} />)}</div>
            </Sortable>
            {canEdit && document.blocks.length > 0 && <div className="event-content-editor__more">{addMenu}</div>}
            {validation && invalidBlockIndex === null && <p className="event-manage-validation" role="alert">{validation}</p>}
        </div>

        <div className={`event-page-side${pageOnPhoneOnly ? " is-phone-page" : ""}`} hidden={!editing}>
            {pageSettings && <PanelSwitch<BuilderSide> className="event-page-side__switch" label={t("manage.blocks.side.aria")} value={shownSide} options={(["block", "page"] as const).map(value => ({value, label: t(`manage.blocks.side.${value}`)}))} controls={value => `${sideID}-${value}`} onChange={value => onSideChange?.(value)} />}
            <div id={`${sideID}-block`} data-side="block" hidden={shownSide !== "block"}>
                {editedBlock ? <PageBlockEditor key={editedBlock.id} eventID={eventID} coverImage={coverImage} block={editedBlock} anchorsInUse={document.blocks.filter(item => item.id !== editedBlock.id).flatMap(item => [item.id, item.anchor ?? ""])} values={values} catalog={catalog} canEdit={canEdit} inPlace error={problems.find(problem => problem.index === editedIndex)?.message ?? (invalidBlockIndex === editedIndex ? validation ?? undefined : undefined)} errors={Object.fromEntries(problems.filter(problem => problem.index === editedIndex && problem.field).map(problem => [problem.field!, problem.message]))} onUpdate={value => updateBlock(editedBlock.id, value)} />
                    : <p className="event-page-side__none">{t("manage.blocks.side.none")}</p>}
            </div>
            {pageSettings && <div id={`${sideID}-page`} data-side="page" hidden={shownSide !== "page"}>{pageSettings}</div>}
        </div>

        <aside className="event-manage-content__preview" aria-label={t("manage.blocks.preview.aria")}>
            <div className="event-preview-switches">
                <div className="ib-seg event-page-mode" role="group" aria-label={t("manage.blocks.mode.aria")}>{(["edit", "preview"] as const).map(value => <button key={value} type="button" aria-pressed={mode === value} onClick={() => {setMode(value); setWriting(false);}}>{t(`manage.blocks.mode.${value}`)}</button>)}</div>
                {editing && <div className="event-page-dock"><div ref={setDock} data-in-place-bar /></div>}
                {editing && <button type="button" className="ib-btn event-page-sheet-open" aria-expanded={sheet} onClick={() => {setSheet(open => !open); setWriting(false);}}>{t(sheet ? "manage.blocks.mode.close" : "manage.blocks.mode.settings")}</button>}
                {!editing && <>
                <EventSelect ariaLabel={t("manage.blocks.preview.viewer")} value={viewer} options={previewViewers()} onValueChange={value => setViewer(value as PreviewViewer)} />
                {/* An obligatory page looks different once agreed: both states are seen. */}
                {confirmButton && confirmAgreed !== undefined && viewer === "participant" && <EventSelect ariaLabel={t("manage.agreement.previewState")} value={previewAgreed ? "agreed" : "waiting"} options={[{value: "waiting", label: t("manage.agreement.previewWaiting")}, {value: "agreed", label: t("manage.agreement.previewAgreed")}]} onValueChange={value => setPreviewAgreed(value === "agreed")} />}
                <EventSelect ariaLabel={t("manage.blocks.preview.phase")} value={activePhase} options={previewPhases()} onValueChange={value => {setPhase(value as PreviewPhase); setRegistration(null);}} />
                {/* After the finish registration is closed: there is nothing to choose. */}
                {activePhase !== "after" && <EventSelect ariaLabel={t("manage.blocks.preview.registration")} value={activeRegistration} options={previewRegistrations()} onValueChange={value => setRegistration(value as PreviewRegistration)} />}
                <HoverTooltip className="event-preview-switches__width" text="" delegate="button" textForTarget={target => target.getAttribute("aria-label") ?? ""}><div className="ib-seg ib-seg--sm" role="group" aria-label={t("manage.blocks.preview.width")}>{[false, true].map(value => <button key={String(value)} type="button" aria-pressed={narrow === value} aria-label={t(value ? "manage.blocks.preview.phone" : "manage.blocks.preview.wide")} onClick={() => setNarrow(value)}>{value ? <Smartphone size={16} aria-hidden="true" /> : <Monitor size={16} aria-hidden="true" />}</button>)}</div></HoverTooltip>
                </>}
            </div>
            {!editing && selectedHidden && <p className="event-preview-note" role="status">{t("manage.blocks.preview.selectedHidden")}</p>}
            <div className={`event-manage-content__preview-window${!editing && narrow ? " is-phone" : ""}${editing ? " is-writing" : ""}`} ref={previewRef} onClickCapture={pressPage}>
                {!editing && accessNotice ? <EmptyState picture="cards" message={t("manage.blocks.preview.accessNotice", {notice: accessNotice})} />
                    : <InPlaceContext.Provider value={target}><div className={previewClassName}>{textPage ? <PageSheet title={previewTitle} foot={strip} outside={!framed}>{page}</PageSheet>
                        : <div className={framed ? "event-organiser-page" : undefined}>{framed && document.blocks[0]?.type !== "hero" && <h1>{previewTitle}</h1>}{page}{strip}</div>}</div></InPlaceContext.Provider>}
            </div>
        </aside>
        {picking && <BlockPicker open types={palette.map(item => item.type)} landing={landing} variables={shownValues} coverImage={coverImage} previewClassName={previewClassName} onClose={() => setPicking(false)} onAdd={addBlock}/>}
    </div></EditedDocumentContext.Provider>;
}
