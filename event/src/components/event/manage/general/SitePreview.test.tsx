// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, render} from "@testing-library/react";
import {SitePreview} from "./SitePreview";
import {t} from "@/i18n/t";

afterEach(() => {cleanup(); vi.unstubAllGlobals();});

// The window of the example in a frame of the given size.
function windowIn(width: number, height: number, theme: "light" | "dark" = "light") {
    let measure: ResizeObserverCallback = () => {};
    vi.stubGlobal("ResizeObserver", class {
        constructor(callback: ResizeObserverCallback) {measure = callback;}
        observe() {}
        disconnect() {}
    });
    const view = render(<SitePreview theme={theme} title="Event" logo="" icon="" footer={{root: {type: "root", version: 1, children: []}}} />);
    act(() => measure([{contentRect: {width, height}} as ResizeObserverEntry], {} as ResizeObserver));
    return {frame: view.container.querySelector<HTMLElement>(".event-site")!, window: view.container.querySelector<HTMLElement>(".event-site__window")!};
}
const marks = (window: HTMLElement) => ["data-tall", "data-phone", "data-low", "data-tiny"].filter(name => window.hasAttribute(name));

describe("the example of the site", () => {
    it.each([
        ["a tall one", 700, 600, ["data-tall"]],
        ["a low one on a laptop", 640, 300, ["data-low"]],
        ["a lower one still", 640, 220, ["data-low", "data-tiny"]],
        ["a phone's", 320, 600, ["data-tall", "data-phone"]],
    ])("tells the page inside which window it has: %s", (_name, width, height, expected) => {
        expect(marks(windowIn(width, height).window)).toEqual(expected);
    });

    it("is one picture with a caption, in the chosen theme", () => {
        const {frame} = windowIn(700, 600, "dark");
        expect(frame.getAttribute("data-theme")).toBe("dark");
        expect(frame.getAttribute("role")).toBe("img");
        expect(frame.getAttribute("aria-label")).toBe(t("manage.settings.sample.caption"));
        expect(frame.hasAttribute("inert")).toBe(true);
    });
});
