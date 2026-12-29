import {readFileSync, readdirSync} from "node:fs";
import {join, resolve} from "node:path";
import {describe, expect, it} from "vitest";

// One height for every button and one-line field: 32px, 44px on touch screens, set in the shared styles only.
const src = resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(src, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const sheets = (readdirSync(src, {recursive: true}) as string[]).filter(file => file.endsWith(".css"));

// Rules that draw a shared control itself (not something inside it) and set its height.
function heights(file: string): {selector: string; value: string}[] {
    return [...read(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) => {
        const ownsControl = selector.split(",").some(part => /(\.ib-btn|\.ib-icon-btn|\.ib-input|\.event-manage-input)(--[a-z]+(?:-[a-z]+)*|\[[^\]]*\]|:[a-z]+(?:-[a-z]+)*(\([^)]*\))?|\.[a-z]+(?:-[a-z]+)*)*\s*$/.test(part.trim()) && !/textarea/.test(part.replace(/:not\(textarea\)/g, "")));
        if (!ownsControl) return [];
        return [...body.matchAll(/(?<![-\w])(?:min-|max-)?height\s*:\s*([^;}!]+)/g)].map(match => ({selector: selector.trim(), value: match[1].trim()}));
    });
}

describe("control height", () => {
    it("is 32px in the shared styles and 44px under a touch pointer", () => {
        expect(read("styles/tokens.css")).toContain("--ib-control-h:32px");
        for (const [file, desktop, touch] of [
            ["../../ui/src/button/button.css", "height:var(--ib-control-h);padding:0 var(--ib-4)", "@media (pointer:coarse){.ib-btn{height:44px}}"],
            ["styles/icon-button.css", "width:var(--ib-control-h);height:var(--ib-control-h)", "@media (pointer:coarse){.ib-icon-btn{width:44px;height:44px}}"],
            ["styles/input.css", "width:100%;height:var(--ib-control-h)", "@media (pointer:coarse){input.ib-input,select.ib-input{height:44px}}"],
            ["styles/event-manage.css", "min-height:var(--ib-control-h);padding:0 var(--ib-3)", "@media (pointer:coarse){.event-manage-input:not(textarea){min-height:44px}}"],
        ]) {
            expect(read(file)).toContain(desktop);
            expect(read(file)).toContain(touch);
        }
    });
    it("is set nowhere else: no page draws a button or a field of another height", () => {
        const allowed = new Set(["var(--ib-control-h)", "44px", "auto"]);
        const other = sheets.flatMap(file => heights(file).filter(({value}) => !allowed.has(value)).map(({selector, value}) => `${file} | ${selector} | ${value}`));
        expect(other).toEqual([]);
    });
});
