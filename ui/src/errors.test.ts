// The one set of error texts (ui/errors), used by every site: en is generated from the backend, uk is written by hand
// (backend/tools/errorcatalog checks both against the code). Here: what the sites rely on.
import {describe, expect, it} from "vitest";
import en from "../errors/en.json";
import moduleEn from "../errors/module.en.json";
import moduleUk from "../errors/module.uk.json";
import uk from "../errors/uk.json";

describe("the shared error texts", () => {
    it("give every code a detail code of its own, which the event site looks up", () => {
        const details = Object.keys(en).map(code => Number(code) % 10_000);
        expect(new Set(details).size).toBe(details.length);
    });

    it("say «module» only in the set of the sites that use the word", () => {
        expect(Object.values({...en, ...uk}).filter(text => /модул|\bmodules?\b/i.test(text))).toEqual([]);
    });

    it("override only codes which exist, in both languages", () => {
        for (const code of [...Object.keys(moduleEn), ...Object.keys(moduleUk)]) {
            expect(en, code).toHaveProperty(code);
            expect(uk, code).toHaveProperty(code);
        }
    });
});
