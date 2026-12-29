// @vitest-environment jsdom
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";

// The sticky save bar pulls itself over the page's bottom padding with a negative margin. Anything that stands after it
// would be drawn under it. jsdom lays nothing out, so the test reads the rule and checks which bars it matches.
const css = readFileSync(join(__dirname, "event-manage-layout.css"), "utf8");
const selector = css.match(/^([^\n{]*event-manage-savebar[^\n{]*)\{margin-bottom:0\}/m)?.[1];

function bar(markup: string): Element {
    document.body.innerHTML = `<div class="event-manage-shell">${markup}</div>`;
    return document.querySelector(".event-manage-savebar") as Element;
}

describe("the save bar", () => {
    it.each([
        ["its form is followed by another block", `<form><div class="event-manage-savebar"></div></form><div>Sign in by code</div>`],
        ["something follows it inside the form", `<form><div class="event-manage-savebar"></div><p>note</p></form>`],
    ])("gives up the negative margin when %s", (_name, markup) => {
        expect(selector, "no rule keeps the bar off the content after it").toBeDefined();
        expect(bar(markup).matches(selector as string)).toBe(true);
    });

    it("keeps it when it ends the page", () => {
        expect(bar(`<div><form><section></section><div class="event-manage-savebar"></div></form><dialog></dialog></div>`).matches(selector as string)).toBe(false);
    });
});
