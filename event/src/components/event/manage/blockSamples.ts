import type {ContentBlock, PageBlockType} from "@/types/eventContent";
import {t} from "@/i18n/t";

export type BlockVariant = {key: string; label: string; patch: Partial<ContentBlock>};

const choice = (key: string, label: string, patch: Partial<ContentBlock> = {variant: key}): BlockVariant => ({key, label: t(label), patch});

/** The layouts a block can be added with; a type without layouts has none. */
export function blockVariants(type: PageBlockType): BlockVariant[] {
    switch (type) {
        case "section": return [choice("left", "manage.blocks.align.left"), choice("center", "manage.blocks.align.center"), choice("right", "manage.blocks.align.right")];
        case "text": return [choice("narrow", "manage.blocks.text.narrow"), choice("wide", "manage.blocks.text.wide")];
        case "hero": return [choice("mass", "manage.blocks.style.branded", {variant: "mass", layout: "split"}), choice("plain", "manage.blocks.style.plain", {variant: "plain", layout: "split"}), choice("center", "manage.blocks.layout.allCenter", {variant: "mass", layout: "center"})];
        case "banner": return [choice("frame", "manage.blocks.banner.frame"), choice("edge", "manage.blocks.banner.edge")];
        case "facts": return [choice("strip", "manage.blocks.facts.strip"), choice("rows", "manage.blocks.layout.rows")];
        case "timeline": return [choice("grid", "manage.blocks.timeline.grid"), choice("list", "manage.blocks.timeline.list")];
        case "countdown": return [choice("split", "manage.blocks.countdown.split"), choice("inline", "manage.blocks.countdown.inline"), choice("center", "manage.blocks.layout.allCenter")];
        case "cta": return [choice("plain", "manage.blocks.style.plain"), choice("mass", "manage.blocks.style.branded")];
        case "divider": return [choice("sm", "manage.blocks.size.small", {size: "sm"}), choice("md", "manage.blocks.size.medium", {size: "md"}), choice("lg", "manage.blocks.size.large", {size: "lg"})];
        default: return [];
    }
}

const rich = (...paragraphs: string[]) => ({root: {type: "root" as const, version: 1, children: paragraphs.map(text => ({type: "paragraph", version: 1, children: [{type: "text", version: 1, text, format: 0, detail: 0, mode: "normal", style: ""}]}))}});
const day = 24 * 60 * 60 * 1000;

/** A block filled with made-up content, only to be looked at in the picker: it is never added to a page. */
export function sampleBlock(type: PageBlockType, now: number, coverImage: string): ContentBlock {
    const id = `sample-${type}`;
    const at = (days: number) => new Date(now + days * day).toISOString();
    const title = t(`manage.blocks.sample.${type}`);
    switch (type) {
        case "section": return {id, type, label: title};
        case "text": return {id, type, richText: rich(t("manage.blocks.sample.paragraph"), t("manage.blocks.sample.paragraph2"))};
        case "hero": return {id, type, by: t("manage.blocks.default.heroBy"), title: "{{event.name}}", kicker: title, note: t("manage.blocks.sample.note"), timerSize: "xl", timerDisplay: "segments", targetDate: at(3),
            items: [{label: t("manage.blocks.sample.formatLabel"), value: t("manage.blocks.sample.formatValue")}, {label: t("manage.blocks.sample.teamLabel"), value: t("manage.blocks.sample.teamValue")}],
            variables: [{name: "event.name", format: "text"}]};
        case "banner": return {id, type, title, widthPercent: 100, imageSource: coverImage ? "preview" : "custom"};
        case "facts": return {id, type, title, items: [{label: t("manage.blocks.sample.tasksLabel"), value: "24"}, {label: t("manage.blocks.sample.teamLabel"), value: t("manage.blocks.sample.teamValue")}, {label: t("manage.blocks.sample.hoursLabel"), value: "8"}]};
        case "timeline": return {id, type, title, items: [1, 2, 3].map(step => ({dateSource: "custom" as const, dateValue: at(step), dateFormat: "date-time" as const, value: t(`manage.blocks.sample.step${step}`)}))};
        case "doc": return {id, type, title, tocTitle: t("manage.blocks.default.tocTitle"), items: [1, 2].map(part => ({label: t(`manage.blocks.sample.part${part}`), richText: rich(t("manage.blocks.sample.paragraph"))}))};
        case "faq": return {id, type, title, openItem: 0, items: [1, 2, 3].map(number => ({label: t(`manage.blocks.sample.question${number}`), richText: rich(t("manage.blocks.sample.answer"))}))};
        case "cta": return {id, type, title, text: t("manage.blocks.sample.ctaText"), action: {label: t("manage.blocks.sample.join"), kind: "join_event"}, secondaryAction: {label: t("manage.blocks.sample.rules"), kind: "link", href: "/rules"}};
        case "countdown": return {id, type, title, text: t("manage.blocks.sample.note"), dateSource: "custom", targetDate: at(3), showFromSource: "none", timerSize: "large", timerDisplay: "segments", surface: "plain"};
        case "results": return {id, type, title, screenId: ""};
        case "divider": return {id, type, line: true};
        case "partners": return {id, type, title, groups: [{title: t("manage.blocks.sample.partnersGroup"), items: [1, 2, 3].map(number => ({name: t("manage.blocks.sample.partner", {n: number}), imageURL: ""}))}]};
    }
}
