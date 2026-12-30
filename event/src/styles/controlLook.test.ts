import {readFileSync, readdirSync} from "node:fs";
import {join, resolve} from "node:path";
import {describe, expect, it} from "vitest";

// Every one-line field, list and date on every site has one corner and one text size (--ib-control-r, --ib-control-fs),
// and every popup has one corner (--ib-popup-r). No sheet and no page gives a control its own.
const root = resolve(import.meta.dirname, "../../..");
const read = (file: string) => readFileSync(join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const files = (dir: string, ending: string) => (readdirSync(join(root, dir), {recursive: true}) as string[])
    .filter(name => name.endsWith(ending) && !name.includes(".test.") && !/user-menus|state-pictures|node_modules/.test(name)).map(name => `${dir}/${name}`);
const SITES = ["event/src", "admin/src", "exercises/src", "id/src", "ui/src", "ui/styles"];

describe("one look of the controls", () => {
    it("is told by the same tokens on every site", () => {
        expect(read("ui/styles/control-look.css")).toContain("--ib-control-r: var(--ib-r); --ib-control-fs: var(--ib-fs-13); --ib-popup-r: var(--ib-r-lg);");
        for (const file of ["event/src/app/siteStyles.ts", "admin/src/app/globals.css", "exercises/src/app/globals.css", "id/src/app/globals.css"])
            expect(readFileSync(join(root, file), "utf8"), file).toContain("ui/styles/control-look.css");
        for (const file of ["ui/src/controls/control.ts", "ui/src/controls/select-menu.tsx", "ui/src/controls/date-time-picker.tsx", "admin/src/components/ui/select.tsx", "id/src/components/ui/input.tsx", "event/src/host/components/ui/control.ts"]) {
            expect(read(file), file).toContain("rounded-(--ib-control-r)");
            expect(read(file), file).toContain("text-[length:var(--ib-control-fs)]");
        }
        for (const file of ["ui/src/controls/popup.ts", "ui/src/controls/dropdown-menu.tsx"]) expect(read(file), file).toContain("rounded-(--ib-popup-r)");
    });

    it("has no sheet that gives a field or a list its own corner or text size", () => {
        const own = /(\.ib-input|\.event-manage-input|\.event-select|\.event-date-picker__trigger)(--[a-z]+(?:-[a-z]+)*|\[[^\]]*\]|:[a-z]+(?:-[a-z]+)*(\([^)]*\))?|\.[a-z]+(?:-[a-z]+)*)*\s*$/;
        // A field drawn inside a frame has none of its own; a touch screen needs 16px, or the phone zooms in.
        const allowed = /^(0|inherit|16px|var\(--ib-control-r\)|var\(--ib-control-fs\)|.*var\(--ib-control-fs\).*|inherit)$/;
        const wrong = SITES.flatMap(dir => files(dir, ".css")).flatMap(file => [...read(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) => {
            if (!selector.split(",").some(part => own.test(part.trim()) && !/--(mono|code)/.test(part))) return [];
            return [...body.matchAll(/(?<![-\w])(border-radius|font-size|font)\s*:\s*([^;}!]+)/g)].filter(([, , value]) => !allowed.test(value.trim())).map(([, property, value]) => `${file} | ${selector.trim()} | ${property}: ${value.trim()}`);
        }));
        expect(wrong).toEqual([]);
    });

    it("has no page that gives a field or a list its own corner or text size", () => {
        const control = /<(Input|NumberInput|PasswordInput|Select|SelectMenu|EventSelect|DateTimePicker|EventDateTimePicker|SearchInput)\b(?:[^<>]|=>)*?>/g;
        const wrong = SITES.flatMap(dir => files(dir, ".tsx")).flatMap(file => [...read(file).matchAll(control)]
            .filter(([tag]) => /(?<![\w:-])(rounded(?!-none)(-[a-z0-9]+)?|text-(xs|sm|base|lg|xl))(?![\w-])/.test(tag.match(/className=(\{[^}]*\}|"[^"]*")/)?.[1] ?? ""))
            .map(([tag]) => `${file} | ${tag.slice(0, 140)}`));
        expect(wrong).toEqual([]);
    });
});
