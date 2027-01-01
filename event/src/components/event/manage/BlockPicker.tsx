"use client";

import {unglue} from "@ui/i18n/shortWords";
import {useMemo, useRef, useState, type KeyboardEvent} from "react";
import {ChevronLeft} from "lucide-react";
import {useT} from "@/i18n/useT";
import {DialogModal} from "@/components/event/DialogModal";
import {ContentBlocks} from "@/components/event/content/ContentBlocks";
import {BlockContent} from "@/components/event/content/BlockContent";
import {EmptyState} from "@/components/ui/EmptyState";
import {livePaletteItems} from "@/components/event/live/liveLayout";
import {LiveMiniature, paletteLayout} from "@/components/event/live/editor/LiveMiniature";
import {useElementSize} from "@/components/event/live/LiveParts";
import {liveSampleResults} from "@/components/event/live/liveSample";
import {useManager} from "./ManagerShell";
import type {ContentValue, PageBlockType} from "@/types/eventContent";
import {blockVariants, sampleBlock, type BlockVariant} from "./blockSamples";
import {blockPalette, createPageBlock} from "./blockPalette";
import "@/components/event/live/editor/liveEditor.css";
import "./blockPicker.css";

const groups: {key: string; types: PageBlockType[]}[] = [
    {key: "cover", types: ["hero", "banner", "cta"]},
    {key: "text", types: ["section", "text", "doc", "faq", "divider"]},
    {key: "time", types: ["facts", "timeline", "countdown"]},
    {key: "people", types: ["partners", "results"]},
];
const points = [1, 2, 3];

// The layout a new block of this type starts with.
function startVariant(type: PageBlockType, landing: boolean): string {
    const created = createPageBlock(type, landing);
    const found = blockVariants(type).find(variant => Object.entries(variant.patch).every(([field, value]) => created[field as keyof typeof created] === value));
    return found?.key ?? "";
}

/**
 * «Add a block»: the blocks at the left, the chosen one at the right as the site draws it, with its own
 * components and made-up content. On a phone the list and the preview take turns.
 */
export function BlockPicker({open, types, landing, variables, coverImage, previewClassName, onClose, onAdd}: {
    open: boolean;
    // The types that can be added to this document now.
    types: PageBlockType[];
    landing: boolean;
    variables: Record<string, ContentValue>;
    coverImage: string;
    previewClassName?: string;
    onClose: () => void;
    onAdd: (type: PageBlockType, patch: BlockVariant["patch"]) => void;
}) {
    const t = useT()
    const [query, setQuery] = useState("");
    const [chosen, setChosen] = useState<PageBlockType | null>(null);
    const [variants, setVariants] = useState<Partial<Record<PageBlockType, string>>>({});
    // Phone only: the preview stands instead of the list.
    const [opened, setOpened] = useState(false);
    const listRef = useRef<HTMLDivElement>(null);
    const labels = new Map(blockPalette().map(item => [item.type, item.label]));
    const needle = query.trim().toLowerCase();
    const shownGroups = groups.map(group => ({key: group.key, types: group.types.filter(type => types.includes(type) && (!needle || unglue(`${labels.get(type)} ${t(`manage.blocks.picker.${type}.about`)}`).toLowerCase().includes(needle)))})).filter(group => group.types.length);
    const order = shownGroups.flatMap(group => group.types);
    const current = chosen && order.includes(chosen) ? chosen : order[0];
    const options = current ? blockVariants(current) : [];
    const variant = current ? options.find(item => item.key === (variants[current] ?? startVariant(current, landing))) ?? options[0] : undefined;

    function close() {
        setQuery("");
        setChosen(null);
        setVariants({});
        setOpened(false);
        onClose();
    }
    function add() {
        if (!current) return;
        onAdd(current, variant?.patch ?? {});
        close();
    }
    function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        const target = event.target as HTMLElement;
        const inList = target.getAttribute("role") === "option";
        if (!inList && target.tagName !== "INPUT") return;
        if (event.key === "Enter") {
            event.preventDefault();
            add();
            return;
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const next = order[Math.min(order.length - 1, Math.max(0, order.indexOf(current) + (event.key === "ArrowDown" ? 1 : -1)))];
        if (!next) return;
        setChosen(next);
        const option = listRef.current?.querySelector<HTMLElement>(`[data-block-type="${next}"]`);
        option?.scrollIntoView?.({block: "nearest"});
        if (inList) option?.focus();
    }

    return <DialogModal open={open} onClose={close} size="lg" title={t("manage.blocks.stack.add")}
        footer={<>
            <button className="ib-btn" type="button" onClick={close}>{t("common.cancel")}</button>
            <button className="ib-btn ib-btn--primary" type="button" disabled={!current} onClick={add}>{t("manage.blocks.picker.add")}</button>
        </>}>
        <div className={`event-block-picker${opened ? " is-opened" : ""}`} onKeyDown={onKeyDown}>
            <div className="event-block-picker__side">
                <input className="event-manage-input" type="search" value={query} aria-label={t("manage.blocks.picker.search")} placeholder={t("manage.blocks.picker.search")} onChange={event => setQuery(event.target.value)}/>
                <div className="event-block-picker__list" role="listbox" aria-label={t("manage.blocks.stack.add")} ref={listRef}>
                    {shownGroups.map(group => <div key={group.key} role="group" aria-label={t(`manage.blocks.picker.group.${group.key}`)}>
                        <p aria-hidden="true">{t(`manage.blocks.picker.group.${group.key}`)}</p>
                        {group.types.map(type => <button key={type} type="button" role="option" data-block-type={type} aria-selected={type === current} tabIndex={type === current ? 0 : -1}
                            onFocus={() => setChosen(type)} onClick={() => {setChosen(type); setOpened(true);}} onDoubleClick={add}>{labels.get(type)}</button>)}
                    </div>)}
                    {!order.length && <EmptyState kind="page" search compact message={t("manage.blocks.picker.nothing")}/>}
                </div>
            </div>
            {current && <div className="event-block-picker__view">
                <button type="button" className="ib-btn event-block-picker__back" onClick={() => setOpened(false)}><ChevronLeft size={16} aria-hidden="true"/>{t("manage.blocks.picker.back")}</button>
                <h3>{labels.get(current)}</h3>
                <p>{t(`manage.blocks.picker.${current}.about`)}</p>
                <ul>{points.map(point => <li key={point}>{t(`manage.blocks.picker.${current}.p${point}`)}</li>)}</ul>
                {variant && <div className="ib-seg ib-seg--sm" role="group" aria-label={t("manage.blocks.picker.variants")}>
                    {options.map(item => <button key={item.key} type="button" aria-pressed={item.key === variant.key} onClick={() => setVariants(all => ({...all, [current]: item.key}))}>{item.label}</button>)}
                </div>}
                <BlockSample type={current} patch={variant?.patch} variables={variables} coverImage={coverImage} previewClassName={previewClassName}/>
            </div>}
        </div>
    </DialogModal>;
}

// The block as the site draws it; nothing in it can be pressed.
function BlockSample({type, patch, variables, coverImage, previewClassName}: {type: PageBlockType; patch?: BlockVariant["patch"]; variables: Record<string, ContentValue>; coverImage: string; previewClassName?: string}) {
    const t = useT()
    const [now] = useState(() => Date.now());
    const block = {...sampleBlock(type, now, coverImage), ...patch};
    const values = useMemo(() => ({...variables, "event.registrationOpen": true}), [variables]);
    return <div className="event-manage-content__preview-window event-block-picker__stage" role="img" aria-label={t("manage.blocks.picker.preview")}>
        <div className={previewClassName} inert>
            {type === "results" ? <ResultsSample title={block.title ?? ""} now={now}/>
                : <ContentBlocks document={{blocks: [block]}} variables={values} coverImage={coverImage} preview previewViewer="guest"/>}
        </div>
    </div>;
}

// A results block reads the event's own screen, so its sample is the results table itself over sample data.
function ResultsSample({title, now}: {title: string; now: number}) {
    const {event} = useManager();
    const [ref, size] = useElementSize<HTMLDivElement>();
    const table = livePaletteItems().find(item => item.key === "table")!;
    const theme = typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    const layout = paletteLayout({...table, preview: {w: 12, h: 6}}, theme, table.props);
    const results = useMemo(() => liveSampleResults(now), [now]);
    return <div className="ib-blocks"><section className="ib-block"><BlockContent constrained={false}>
        <div className="ib-block__head"><h2 className="ib-block__title">{title}</h2></div>
        <div ref={ref} className="event-block-picker__results">{size.width > 0 && <LiveMiniature layout={layout} event={event} results={results} sample box={{width: size.width, height: size.width * 405 / 960}} crop={{w: 12, h: 6}}/>}</div>
    </BlockContent></section></div>;
}
