import type {ContentBlock, ContentDocument} from "@/types/eventContent";
import {blockElementID, contentImageURL} from "./ContentBlocks";

// How the blocks of a page change at their moment: the place opens smoothly, what is being read does not move.
export const REVEAL_MS = 450;
export const IMAGE_WAIT_MS = 2_500;

const shown = (document: ContentDocument) => document.blocks.filter(block => block.type !== "pending");

export type BlockChange = {added: ContentBlock[]; removed: ContentBlock[]};

export function blockChange(previous: ContentDocument, next: ContentDocument): BlockChange {
    const before = new Set(shown(previous).map(block => block.id));
    const after = new Set(shown(next).map(block => block.id));
    return {added: shown(next).filter(block => !before.has(block.id)), removed: shown(previous).filter(block => !after.has(block.id))};
}

function pictures(value: unknown, found: Set<string>) {
    if (typeof value === "string") {
        if (value.startsWith("/api/events/")) found.add(value);
    } else if (value && typeof value === "object") {
        for (const [key, item] of Object.entries(value)) {
            if (key === "imageURL" && typeof item === "string" && item) found.add(item);
            else pictures(item, found);
        }
    }
}

// The pictures of new blocks are read before the blocks are shown, but never waited for long.
export async function preloadPictures(blocks: ContentBlock[]): Promise<void> {
    const found = new Set<string>();
    pictures(blocks, found);
    if (!found.size) return;
    let timer: number | undefined;
    await Promise.race([
        Promise.all([...found].map(source => new Promise<void>(resolve => {
            const image = new Image();
            image.onload = image.onerror = () => resolve();
            image.src = contentImageURL(source) ?? source;
        }))),
        new Promise<void>(resolve => { timer = window.setTimeout(resolve, IMAGE_WAIT_MS); }),
    ]);
    window.clearTimeout(timer);
}

const element = (block: ContentBlock) => window.document.getElementById(blockElementID(block));
const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;
const canAnimate = (node: HTMLElement) => typeof node.animate === "function" && !still();

function collapsed(): Keyframe {
    return {height: "0px", paddingTop: "0px", paddingBottom: "0px", marginTop: "0px", marginBottom: "0px", opacity: 0};
}

function box(node: HTMLElement, height: number): Keyframe {
    const style = window.getComputedStyle(node);
    return {height: `${height}px`, paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, marginTop: style.marginTop, marginBottom: style.marginBottom, opacity: 1};
}

function scroller(node: HTMLElement): HTMLElement | Window {
    for (let parent = node.parentElement; parent && parent !== window.document.body; parent = parent.parentElement) {
        if (/(auto|scroll)/.test(window.getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight) return parent;
    }
    return window;
}

export type Held = {anchor: HTMLElement | null; top: number; heights: number[]};

// Before the swap: blocks that leave with nothing in their place close first; the rest is measured.
export async function beforeSwap(previous: ContentDocument, change: BlockChange): Promise<Held> {
    const leaving = change.removed.slice(change.added.length).map(element).filter(node => node !== null);
    await Promise.all(leaving.filter(node => canAnimate(node) && node.getBoundingClientRect().top >= 0).map(node => {
        node.style.overflow = "hidden";
        return node.animate([box(node, node.getBoundingClientRect().height), collapsed()], {duration: REVEAL_MS, easing: "ease-in-out", fill: "forwards"}).finished.catch(() => undefined);
    }));
    const gone = new Set(change.removed.map(block => block.id));
    const anchor = shown(previous).filter(block => !gone.has(block.id)).map(element)
        .find(node => !!node && node.getBoundingClientRect().bottom > 0) ?? null;
    return {
        anchor, top: anchor?.getBoundingClientRect().top ?? 0,
        heights: change.removed.slice(0, change.added.length).map(block => element(block)?.getBoundingClientRect().height ?? 0),
    };
}

// After the swap, before paint: the reading position is put back, then each new block opens.
export function afterSwap(change: BlockChange, held: Held) {
    if (held.anchor?.isConnected) {
        const moved = held.anchor.getBoundingClientRect().top - held.top;
        if (moved) scroller(held.anchor).scrollBy({top: moved, behavior: "instant"});
    }
    change.added.forEach((block, index) => {
        const node = element(block);
        // A block above the screen appears at once: its motion would not be seen and would move the text being read.
        if (!node || !canAnimate(node)) return;
        const rect = node.getBoundingClientRect();
        if (rect.top < 0) return;
        const from = held.heights[index];
        const start = from ? {...box(node, from), opacity: 0} : collapsed();
        const overflow = node.style.overflow;
        node.style.overflow = "hidden";
        const animation = node.animate([start, box(node, rect.height)], {duration: REVEAL_MS, easing: "ease-in-out"});
        const restore = () => { node.style.overflow = overflow; };
        animation.finished.then(restore, restore);
    });
}
