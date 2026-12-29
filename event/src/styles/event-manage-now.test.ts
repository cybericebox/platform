import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";

// Two rules for one class of «Головна» once broke the page: the older one kept the alignment and the sizes of a layout
// that was gone.
describe("the styles of «Головна»", () => {
    it("describe each selector once outside the media queries", () => {
        const css = readFileSync("src/styles/event-manage-now.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "");
        const selectors = [...css.matchAll(/([^{}]+)\{[^}]*\}/g)].flatMap(match => match[1].split(",").map(selector => selector.trim()));
        expect(selectors.length).toBeGreaterThan(30);
        expect(selectors.filter((selector, index) => selectors.indexOf(selector) !== index)).toEqual([]);
    });
});
