import {readdirSync, readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";

// An empty table fills its block exactly. Padding that a page gives to every cell also lands on the cell of the empty
// state and makes the block taller than its frame: a scroll bar over nothing.
const styles = (dir: string): string[] => readdirSync(dir, {withFileTypes: true}).flatMap(entry =>
    entry.isDirectory() ? styles(join(dir, entry.name)) : entry.name.endsWith(".css") ? [join(dir, entry.name)] : []);

describe("the height of an empty table", () => {
    it("no page pads every cell of a table, the empty state one among them", () => {
        const guilty = styles(join(process.cwd(), "src")).flatMap(file => [...readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
            // (A side padding only, `0 12px`, adds no height.)
            .filter(([, , body]) => /(^|;)\s*padding(-block|-top|-bottom)?\s*:(?!\s*0(\s|;|$))/.test(body))
            .flatMap(([, selectors]) => selectors.split(",").map(selector => selector.trim()))
            .filter(selector => /\.ib-table(?![\w-]).*\btd$/.test(selector) && !selector.includes(":not(.ib-table__state)"))
            .map(selector => `${file.slice(file.indexOf("src"))}: ${selector}`));
        expect(guilty).toEqual([]);
    });
});
