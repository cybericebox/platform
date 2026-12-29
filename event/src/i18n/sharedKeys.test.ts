// The event's own look lives in ui/src/ds and speaks through the event catalog: every key it names must be there.
import {describe, expect, it} from "vitest";
import {readdirSync, readFileSync} from "node:fs";
import {join, resolve} from "node:path";
import ownEn from "../../messages/en.json";
import ownUk from "../../messages/uk.json";
import sharedEn from "../../../ui/messages/en.json";
import sharedUk from "../../../ui/messages/uk.json";

const dir = resolve(import.meta.dirname, "../../../ui/src/ds");
const en: Record<string, unknown> = {...sharedEn, ...ownEn}, uk: Record<string, unknown> = {...sharedUk, ...ownUk};

describe("texts of the shared event components", () => {
    it("are in uk and en", () => {
        const keys = readdirSync(dir).filter(name => /\.tsx?$/.test(name)).flatMap(name => [...readFileSync(join(dir, name), "utf8").matchAll(/\bt(?:Rich)?\(\s*"([a-zA-Z0-9_.-]+)"/g)].map(match => match[1]));
        expect(keys.length).toBeGreaterThan(0);
        expect(keys.filter(key => !(key in uk && key in en))).toEqual([]);
    });
});
