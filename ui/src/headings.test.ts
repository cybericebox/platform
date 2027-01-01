// @vitest-environment node
// A heading has no full stop at its end. An explanation, a hint and an error are sentences and keep theirs.
import {existsSync, readFileSync} from "node:fs";
import path from "node:path";
import {expect, it} from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../..");
const CATALOGS = ["id", "admin", "exercises", "event", "ui"].flatMap(site => ["uk", "en", "common.uk", "common.en"].map(name => `${site}/messages/${name}.json`))
    .filter(file => existsSync(path.join(ROOT, file)));

// by its last word: title, title1, notFoundTitle, heading, and the lines of a heading in two lines
const HEADING = /(?:^|\.)(?:\w*(?:title|heading|headline)\d?|line\d)$/i;
// the names of these end the same way, but they are a sentence under a heading, a hint or an error
const SENTENCE = /subtitle|\.validation\.|\.error\.|\.help\.|\.paletteDescription\./i;
// headings whose key does not say so, and the other way round
const ALSO_HEADINGS = ["challenges.part.waiting", "challenges.part.waitingSolo", "challenges.part.later", "challenges.part.countdown"];
const NOT_HEADINGS = ["lab.preview.limit.title"];

it.each(CATALOGS)("no heading of %s ends with a full stop", file => {
    const texts = JSON.parse(readFileSync(path.join(ROOT, file), "utf8")) as Record<string, string>;
    const headings = Object.keys(texts).filter(key => ALSO_HEADINGS.includes(key) || (HEADING.test(key) && !SENTENCE.test(key) && !NOT_HEADINGS.includes(key)));
    expect(headings.filter(key => /[^.]\.$/.test(texts[key]!.trim()))).toEqual([]);
});
