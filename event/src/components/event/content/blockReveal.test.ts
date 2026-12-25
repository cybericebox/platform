// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {afterSwap, beforeSwap, blockChange, IMAGE_WAIT_MS, preloadPictures} from "./blockReveal";

const block = (id: string, type: "section" | "pending" = "section") => ({id, type, label: id});
afterEach(() => { document.body.innerHTML = ""; vi.useRealTimers(); vi.unstubAllGlobals(); });

it("counts a kept place as not yet shown", () => {
    const change = blockChange({blocks: [block("a"), block("b", "pending"), block("c")]}, {blocks: [block("a"), block("b")]});
    expect(change.added.map(item => item.id)).toEqual(["b"]);
    expect(change.removed.map(item => item.id)).toEqual(["c"]);
});

function place(id: string, top: number, height = 100) {
    const node = document.createElement("section");
    node.id = id;
    node.getBoundingClientRect = () => ({top, bottom: top + height, height} as DOMRect);
    node.animate = vi.fn(() => ({finished: Promise.resolve()}) as unknown as Animation);
    document.body.appendChild(node);
    return node;
}
const motion = (reduced: boolean) => vi.stubGlobal("matchMedia", () => ({matches: reduced}));

it("opens a new block, and only moves nothing when motion is reduced", async () => {
    const change = blockChange({blocks: []}, {blocks: [block("a")]});
    for (const reduced of [false, true]) {
        document.body.innerHTML = "";
        motion(reduced);
        const held = await beforeSwap({blocks: []}, change);
        const node = place("a", 40);
        afterSwap(change, held);
        expect(node.animate).toHaveBeenCalledTimes(reduced ? 0 : 1);
    }
});

it("keeps the text being read in place and opens nothing above the screen", async () => {
    motion(false);
    const previous = {blocks: [block("reading")]};
    const change = blockChange(previous, {blocks: [block("above"), block("reading")]});
    const reading = place("reading", 50);
    const scrollBy = vi.fn();
    vi.stubGlobal("scrollBy", scrollBy);
    const held = await beforeSwap(previous, change);
    const above = place("above", -200);
    reading.getBoundingClientRect = () => ({top: 150, bottom: 250, height: 100} as DOMRect);
    afterSwap(change, held);
    expect(scrollBy).toHaveBeenCalledWith({top: 100, behavior: "instant"});
    expect(above.animate).not.toHaveBeenCalled();
});

it("does not wait long for a picture that does not come", async () => {
    vi.useFakeTimers();
    let done = false;
    void preloadPictures([{id: "a", type: "banner", imageURL: "/api/events/e/content-images/1"}]).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(IMAGE_WAIT_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
});
