import {readdirSync, readFileSync} from "node:fs";
import {join, relative} from "node:path";
import {describe, expect, it} from "vitest";

// The browser asks before a reload while something is unsaved ON THE SCREEN. A draft of a window or a panel must go
// quiet when that closes (`{open}`), one that holds no work says so (`dirty: () => false`), and a draft of a page is
// listed here. A new draft fails this until it is one of the three.
const source = join(__dirname, "../../..");
const pageDrafts = new Set([
    "registration",
    "registration-answers",
    "invitation-answers",
    "schedule-parts",
    "countdown",
    "survey-forms",
    "landing",
    "results",
    "participation",
    "lab-schedule",
    "page-agreement-words",
    "form-answers",
    "content-page-${key}",
    "broadcast-compose",
    "appearance-colors",
    "appearance-footer",
    "general-name",
    "general-description",
    "brand-${kind}",
    "extra-fields-${scope}",
    "mail-identity",
    "mail-smtp",
    "challenge-scoring-table",
    "preview-settings",
    "email-templates-${signal}",
    "in-app-templates-${signal}",
    "team-join-code",
    "participation-answers-${scope}",
    "team-name",
    "create-team-name",
    "create-team-fields",
    "profile-pseudonym",
]);

const files = (dir: string): string[] => readdirSync(dir, {withFileTypes: true}).flatMap(entry => entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [join(dir, entry.name)] : []);

// The whole call, up to the bracket that closes it.
function calls(text: string): string[] {
    const found: string[] = [];
    for (const match of text.matchAll(/useSessionDraftState\b[^(\n]*?(?:<[^\n]*?>)?\(/g)) {
        if (/function\s+$/.test(text.slice(0, match.index))) continue;
        let depth = 1, at = match.index + match[0].length;
        while (depth && at < text.length) {depth += text[at] === "(" ? 1 : text[at] === ")" ? -1 : 0; at++;}
        found.push(text.slice(match.index + match[0].length, at - 1));
    }
    return found;
}

const drafts = files(source).flatMap(path => calls(readFileSync(path, "utf8")).map(call => ({file: relative(source, path), slot: call.split(",")[0].replace(/[`"']/g, ""), call})));

describe("every draft belongs to a page, a window or nothing", () => {
    it("finds the drafts", () => expect(drafts.length).toBeGreaterThan(50));
    it("has no draft of unknown owner", () => {
        const unknown = drafts.filter(({call, slot}) => !/\bopen\b|dirty: \(\) => false/.test(call) && !pageDrafts.has(slot)).map(({file, slot}) => `${file}: ${slot}`);
        expect(unknown).toEqual([]);
    });
});
