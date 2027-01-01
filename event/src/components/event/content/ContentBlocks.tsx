import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {BlockContent} from "./BlockContent";
import {blockLayoutProps} from "./blockLayout";
import {usePageTitled} from "./PageColumn";
import type {ContentImageDimensions} from "@/types/contentImages";
import {Plus} from "lucide-react";
import {EmptyState} from "@/components/ui/EmptyState";
import {Fragment, type CSSProperties, type ReactNode} from "react";
import {TeamConfirmPrompt} from "@/components/event/participation/TeamConfirmPrompt";
import type {ContentBlock, ContentDocument} from "@/types/eventContent";
import {EventRichTextView} from "./EventRichTextView";
import {richTextHasContent} from "./richTextState";
import {CountdownValue} from "./CountdownDisplay";
import {ProportionalBannerImage} from "./ProportionalBannerImage";
import {formatDateTime} from "./dateDisplay";
import {ActionBlock, type PreviewViewer} from "./ActionBlock";
import {ResultsBlock} from "./ResultsBlock";
import {PartnersBlock} from "./PartnersBlock";
import {CountdownWindow} from "./CountdownWindow";
import {blockDataGap, countdownTarget} from "./blockDataGaps";
import {apiOrigin} from "@/utils/origins";
import {t} from "@/i18n/t";

type Value = string | number | boolean | null;

// The texts of a block that the constructor lets the organiser write right in the page.
export type EditableField = "label" | "title" | "sub" | "text" | "by" | "kicker" | "note" | "richText" | "action:label" | "secondaryAction:label";

// What the constructor adds to a page it draws: the editors of one block, in place of its texts.
export type BlockEditing = {
    blockID: string | null;
    field: (field: EditableField) => ReactNode;
    // An empty optional text has no place of its own until the organiser asks for it: the page does not jump.
    shows: (field: EditableField) => boolean;
    // Above a block: its bar. Under it: what is wrong with it.
    before?: (blockID: string) => ReactNode;
    after?: (blockID: string) => ReactNode;
};

function compare(actual: Value | undefined, operator: string, expected: Value): boolean {
    if (actual === undefined || actual === null) return false;
    switch (operator) {
        case "equals": return actual === expected;
        case "not_equals": return actual !== expected;
        case "greater_than": return typeof actual === "number" && typeof expected === "number" && actual > expected;
        case "greater_or_equal": return typeof actual === "number" && typeof expected === "number" && actual >= expected;
        case "less_than": return typeof actual === "number" && typeof expected === "number" && actual < expected;
        case "less_or_equal": return typeof actual === "number" && typeof expected === "number" && actual <= expected;
        case "before": return typeof actual === "string" && typeof expected === "string" && Date.parse(actual) < Date.parse(expected);
        case "after": return typeof actual === "string" && typeof expected === "string" && Date.parse(actual) > Date.parse(expected);
        default: return false;
    }
}

export function contentBlockVisible(block: ContentBlock, variables: Record<string, Value>): boolean {
    return (block.visibility ?? []).every(rule => compare(variables[rule.variable], rule.operator, rule.value));
}

const numberFormat = () => new Intl.NumberFormat(getLocale());

export function replaceVariables(text: string, variables: Record<string, Value>, declared: Map<string, string>, inMarkdown = false, dateDisplays?: Record<string, {format: "date-time" | "date" | "time" | "short" | "custom"; pattern?: string}>): string {
    return text.replace(/\{\{([a-z][a-zA-Z0-9.]*)\}\}/g, (token, name: string) => {
        const format = declared.get(name);
        if (!format) return token;
        const value = variables[name];
        if (value === undefined || value === null) return "";
        if (typeof value === "boolean") return value ? t("common.yes") : t("common.no");
        // Values come from event settings, not the Markdown author. Keep them
        // as literal text so they cannot create links or formatting on insert.
        const rendered = format === "date-time" && typeof value === "string" && !Number.isNaN(Date.parse(value))
            ? formatDateTime(value, dateDisplays?.[name]?.format, dateDisplays?.[name]?.pattern)
            : format === "number" && typeof value === "number" ? numberFormat().format(value) : String(value);
        return inMarkdown ? rendered.replace(/[\\`*_[\]{}()#+!>|~]/g, "\\$&") : rendered;
    });
}

// The element id links target (#anchor, /slug#anchor); blocks without an
// anchor keep their generated id.
export function blockElementID(block: ContentBlock): string {
    return block.anchor?.trim() || block.id;
}

// The page title is not shown on the page: the first block heading becomes the h1.
function headingBlockID(blocks: ContentBlock[], coverImage: string | undefined): string | undefined {
    return blocks.find(block => {
        switch (block.type) {
            case "banner": return !!block.title && !!bannerImageURL(block.imageSource === "custom" ? block.imageURL : coverImage);
            case "hero": case "section": return true;
            case "doc": case "facts": case "timeline": case "faq": case "cta": case "countdown": case "partners": return !!block.title;
            default: return false;
        }
    })?.id;
}

export function contentImageURL(source: string | undefined): string | undefined {
    return bannerImageURL(source);
}

function bannerImageURL(source: string | undefined): string | undefined {
    if (!source) return undefined;
    if (source.startsWith("/api/events/") && apiOrigin) {
        const version = source.includes("/content-images/") ? "?v=2" : "";
        return `${apiOrigin}${source}${version}`;
    }
    return source;
}

// `title` is never shown: it is a visually hidden h1 used only when neither the page nor a block has a heading.
export function ContentBlocks({document, variables, title, selectedBlockId, coverImage, eventID, page, preview, previewViewer, imageDimensions, initialNow, editing}: {
    document: ContentDocument;
    variables: Record<string, Value>;
    title?: string;
    selectedBlockId?: string;
    coverImage?: string;
    eventID?: string;
    // The slug of the page the blocks belong to (a results block reads through it); none on the landing.
    page?: string;
    preview?: boolean;
    previewViewer?: PreviewViewer;
    imageDimensions?: ContentImageDimensions;
    initialNow?: number;
    // The constructor's editing mode: every block of the page is drawn, whatever its condition says.
    editing?: BlockEditing;
}) {
    const t = useT()
    const titled = usePageTitled();
    const blocks = editing ? document.blocks : document.blocks.filter(block => contentBlockVisible(block, variables));
    const primaryID = headingBlockID(blocks, coverImage);
    // The team confirmation prompt shows once, under the first block that carries the join button.
    const joinPromptBlockID = blocks.find(block => block.type === "cta" && [block.action, block.secondaryAction].some(action => action?.kind === "join_event"))?.id;
    return <div className="ib-blocks">
        {!titled && !primaryID && title && <h1 className="ib-visually-hidden">{title}</h1>}
        {!preview && !blocks.length && <EmptyState picture="cards" message={t("content.page.empty")} />}
        {blocks.map((block, blockIndex) => {
            const node = (() => {
            // Nothing is known of a block before its time: it takes no room until it comes.
            if (block.type === "pending") return null;
            const Heading = block.id === primaryID ? "h1" : "h2";
            const declared = new Map((block.variables ?? []).map(variable => [variable.name, variable.format]));
            const render = (value = "", field = "") => replaceVariables(value, variables, declared, false, block.dateDisplays?.[field]);
            const edited = editing?.blockID === block.id ? editing : null;
            // A text as the page shows it, or its editor; `has` keeps the place of an empty one that is being written.
            const words = (value: string | undefined, field: EditableField) => edited ? edited.field(field) : editing && !value ? ghost : render(value, field);
            const has = (value: unknown, field: EditableField) => !!value || !!edited?.shows(field);
            // What a block is made of keeps a pale word while it is empty, so that it can be found and pressed.
            const ghost = <span className="event-in-place__ghost">{t("manage.blocks.write.ghost")}</span>;
            const heading = has(block.title, "title") || has(block.sub, "sub") ? <div className="ib-block__head">
                {has(block.title, "title") && <Heading className="ib-block__title">{words(block.title, "title")}</Heading>}
                {has(block.sub, "sub") && <p className="ib-block__sub">{words(block.sub, "sub")}</p>}
            </div> : null;
            if (block.type === "banner") {
                const imageURL = bannerImageURL(block.imageSource === "custom" ? block.imageURL : coverImage);
                return <section className={`ib-block ib-block-banner${block.variant === "frame" ? " ib-block-banner--frame" : ""}${block.layout === "center" ? " ib-block-banner--caption-center" : block.layout === "right" ? " ib-block-banner--caption-right" : ""}`} key={block.id} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined}>
                <div className="ib-block-banner__inner" style={{"--ib-banner-width": `${block.widthPercent ?? 100}%`} as CSSProperties}>
                    {imageURL ? <ProportionalBannerImage src={imageURL} dimensions={imageDimensions?.[block.imageSource === "custom" ? block.imageURL ?? "" : coverImage ?? ""]} alt={render(block.title, "title") || t("content.banner.alt")} eager={blockIndex === 0} /> : <div className="ib-block-banner__placeholder"><strong>{edited ? words(block.title, "title") : render(block.title, "title") || String(variables["event.name"] ?? "")}</strong></div>}
                    {imageURL && has(block.title, "title") && <div className="ib-block-banner__caption"><Heading>{words(block.title, "title")}</Heading></div>}
                </div>
            </section>;
            }
            if (block.type === "hero") {
                const target = countdownTarget(block, variables);
                const gap = !!blockDataGap(block, variables);
                const mass = block.variant === "mass";
                return <section className={`ib-block ib-block-hero${mass ? " ib-mass ib-mass-waves" : ""}${block.layout === "center" ? " ib-block-hero--center" : ""}${block.timerSize !== "large" ? " ib-block-hero--timer-xl" : ""}`} key={block.id} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined} data-preview-gap={(gap && preview) || undefined}>
                    <BlockContent constrained={block.maxWidth !== undefined}>
                        {has(block.by, "by") && <p className="ib-block-hero__by">{words(block.by, "by")}</p>}
                        {has(block.kicker, "kicker") && <span className="ib-block-hero__kicker">{words(block.kicker, "kicker")}</span>}
                        <Heading className="ib-block-hero__title">{words(block.title, "title")}</Heading>
                        <div className="ib-block-hero__row">
                            <dl className="ib-block-hero__facts">{(block.items ?? []).map((item, index) => <div key={index}><dt>{render(item.label, `item:${index}:label`)}</dt><dd>{render(item.value, `item:${index}:value`)}</dd></div>)}</dl>
                            {/* On the site the timer and its note leave once the target time has come: «00 00 00» says nothing. */}
                            <CountdownWindow initialNow={initialNow} target={target} hideAfterFinish={!preview && !!(block.targetVariable || block.targetDate)}>
                                <div className="ib-block-hero__aside">
                                    {(block.targetVariable || block.targetDate) && (!gap || preview) && <CountdownValue initialNow={initialNow} target={target} display={block.timerDisplay} />}
                                    {has(block.note, "note") && <p className="ib-block-hero__note">{words(block.note, "note")}</p>}
                                </div>
                            </CountdownWindow>
                        </div>
                    </BlockContent>
                </section>;
            }
            if (block.type === "section") return <section className={`ib-block${block.variant === "center" ? " ib-block-section--center" : block.variant === "right" ? " ib-block-section--right" : block.variant === "justify" ? " ib-block-section--justify" : ""}`} key={block.id} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined}>
                <BlockContent constrained={block.maxWidth !== undefined}><Heading className="ib-block__title">{words(block.label, "label")}</Heading></BlockContent>
            </section>;
            if (block.type === "text") return <section className={`ib-block ib-block-text${block.variant === "wide" ? " ib-block-text--wide" : ""}`} key={block.id} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined}>
                <BlockContent constrained={block.maxWidth !== undefined}><div className="ib-block-prose">
                    {edited ? edited.field("richText") : editing && !richTextHasContent(block.richText) ? <p className="event-in-place__ghost">{t("manage.blocks.write.ghost")}</p> : <EventRichTextView value={block.richText} variables={variables} dateDisplays={block.dateDisplays?.richText} />}
                </div></BlockContent>
            </section>;
            if (block.type === "doc") return <section className="ib-block ib-block-doc" key={block.id} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined}>
                <BlockContent constrained={block.maxWidth !== undefined}>{heading}<div className="ib-block-doc__grid">
                    <article className="ib-block-prose">{(block.items ?? []).map((item, index) => {
                        const sectionID = `doc-${blockIndex}-${index}`;
                        return <section key={sectionID} aria-labelledby={sectionID}><h3 id={sectionID}>{render(item.label, `item:${index}:label`)}</h3><EventRichTextView value={item.richText} variables={variables} dateDisplays={block.dateDisplays?.[`item:${index}:richText`]} /></section>;
                    })}</article>
                    <nav className="ib-toc" aria-label={render(block.tocTitle || t("content.toc.title"), "tocTitle")}><p className="ib-toc__title">{render(block.tocTitle || t("content.toc.title"), "tocTitle")}</p><ol className="ib-toc__list">{(block.items ?? []).map((item, index) => <li key={index}><a className="ib-toc__link" href={`#doc-${blockIndex}-${index}`}>{render(item.label, `item:${index}:label`)}</a></li>)}</ol></nav>
                </div></BlockContent>
            </section>;
            if (block.type === "facts") return <section className={`ib-block ib-block-facts${block.variant === "rows" ? " ib-block-facts--rows" : ""}`} key={block.id} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined}><BlockContent constrained={block.maxWidth !== undefined}>{heading}<dl className="ib-block-facts__list">{(block.items ?? []).map((item, index) => <div className="ib-block-facts__item" key={index}><dt>{render(item.label, `item:${index}:label`)}</dt><dd>{render(item.value, `item:${index}:value`)}</dd></div>)}</dl></BlockContent></section>;
            if (block.type === "timeline") return <section className={`ib-block ib-block-timeline${block.variant === "list" ? " ib-block-timeline--list" : ""}`} key={block.id} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined}><BlockContent constrained={block.maxWidth !== undefined}>{heading}<ol className="ib-block-timeline__list">{(block.items ?? []).map((item, index) => <li className="ib-block-timeline__step" key={index}><time className="ib-block-timeline__time" dateTime={item.dateSource === "custom" ? item.dateValue : String(variables[item.dateVariable ?? ""] ?? "")}>{formatDateTime(item.dateSource === "custom" ? item.dateValue ?? "" : String(variables[item.dateVariable ?? ""] ?? ""), item.dateFormat, item.datePattern)}</time><p className="ib-block-timeline__label">{render(item.value, `item:${index}:value`)}</p></li>)}</ol></BlockContent></section>;
            if (block.type === "faq") return <section className="ib-block ib-block-faq" key={block.id} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined}><BlockContent constrained={block.maxWidth !== undefined}>{heading}<div className="ib-accordion ib-accordion--lg">{(block.items ?? []).map((item, index) => <details className="ib-accordion__item" key={index} open={index === block.openItem}><summary className="ib-accordion__q">{render(item.label, `item:${index}:label`)}<Plus className="ib-icon ib-accordion__icon" aria-hidden="true" /></summary><div className="ib-accordion__a ib-block-prose"><EventRichTextView value={item.richText} variables={variables} dateDisplays={block.dateDisplays?.[`item:${index}:richText`]} /></div></details>)}</div></BlockContent></section>;
            if (block.type === "cta") {
                return <Fragment key={block.id}><ActionBlock layoutProps={blockLayoutProps(block)} id={blockElementID(block)} title={has(block.title, "title") ? words(block.title, "title") : ""} text={has(block.text, "text") ? words(block.text, "text") : ""} variant={block.variant} alignment={block.actionAlignment} selected={selectedBlockId === block.id} primaryHeading={block.id === primaryID} preview={preview} previewViewer={previewViewer} actions={[block.action, block.secondaryAction].filter(action => !!action).map(action => {
                    const primary = action === block.action;
                    // In the constructor a button is a plain one with the organiser's words: where it leads is set beside the page.
                    const field = primary ? "action:label" : "secondaryAction:label";
                    if (editing) return {label: words(action.label, field), kind: "link" as const, href: "#"};
                    return {label: render(action.label, primary ? "action:label" : "secondaryAction:label"), kind: action.kind, href: render(action.href, primary ? "action:href" : "secondaryAction:href")};
                })} registrationOpen={variables["event.registrationOpen"] === true} joinPolicy={String(variables["event.joinPolicy"] ?? "")} startAt={String(variables["event.startAt"] ?? "")} finishAt={String(variables["event.effectiveFinishAt"] ?? "")} eventID={eventID ?? ""} />{block.id === joinPromptBlockID && eventID && <TeamConfirmPrompt eventID={eventID} />}</Fragment>;
            }
            if (block.type === "countdown") {
                const target = countdownTarget(block, variables);
                const gap = !!blockDataGap(block, variables);
                if (gap && !preview) return null;
                const showFrom = editing ? null : block.showFromSource === "custom" ? block.showFromDate : block.showFromSource === "event" ? variables[block.showFromVariable ?? ""] : null;
                return <CountdownWindow initialNow={initialNow} key={block.id} showFrom={typeof showFrom === "string" ? showFrom : null} target={typeof target === "string" ? target : null} hideAfterFinish={!editing && block.hideAfterFinish}><section className={`ib-block ib-block-countdown${block.variant === "center" ? " ib-block-countdown--center" : block.variant === "inline" ? " ib-block-countdown--inline" : ""}${!block.title && !block.text ? " ib-block-countdown--timer-only" : ""}${block.timerSize === "xl" ? " ib-block-countdown--timer-xl" : ""}${block.surface === "frame" ? " ib-block-countdown--frame" : ""} ib-block-countdown--text-${block.verticalAlignment ?? "center"}`} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined} data-preview-gap={gap || undefined}><BlockContent constrained={block.maxWidth !== undefined}><div>{has(block.title, "title") && <Heading className="ib-block-countdown__title">{words(block.title, "title")}</Heading>}{has(block.text, "text") && <p className="ib-block-countdown__text">{words(block.text, "text")}</p>}</div><div className="ib-block-countdown__side"><CountdownValue initialNow={initialNow} target={typeof target === "string" ? target : null} display={block.timerDisplay} /></div></BlockContent></section></CountdownWindow>;
            }
            if (block.type === "partners") return <PartnersBlock layoutProps={blockLayoutProps(block)} key={block.id} id={blockElementID(block)} selected={selectedBlockId === block.id} heading={heading} text={has(block.text, "text") ? words(block.text, "text") : ""} groups={(block.groups ?? []).map((group, groupIndex) => ({
                title: render(group.title, `group:${groupIndex}:title`),
                items: group.items.map(logo => ({name: render(logo.name), imageURL: bannerImageURL(logo.imageURL) ?? "", href: logo.href})),
            }))} />;
            if (block.type === "results") {
                if (!eventID) return null;
                return <section className="ib-block ib-block-results-wrap" key={block.id} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined}>
                    <BlockContent constrained={block.maxWidth !== undefined}>{heading}<ResultsBlock eventID={eventID} page={page} blockID={block.id} preview={preview} /></BlockContent>
                </section>;
            }
            if (block.type === "divider") return <section className={`ib-block ib-block-divider${block.size === "sm" ? " ib-block-divider--sm" : block.size === "lg" ? " ib-block-divider--lg" : ""}${block.line ? " ib-block-divider--line" : ""}`} key={block.id} id={blockElementID(block)} {...blockLayoutProps(block)} data-preview-selected={selectedBlockId === block.id || undefined}><div className="ib-block__in" /></section>;
            return null;
            })();
            return editing ? <Fragment key={block.id}>{editing.before?.(block.id)}{node}{editing.after?.(block.id)}</Fragment> : node;
        })}
    </div>;
}
