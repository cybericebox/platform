// @vitest-environment jsdom
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {afterEach, describe, expect, it} from "vitest";
import {cleanup, render} from "@testing-library/react";
import {EventRichTextView} from "./EventRichTextView";

afterEach(() => {cleanup(); document.head.innerHTML = "";});

const line = (text: string) => ({root: {type: "root" as const, version: 1, children: [{type: "paragraph", version: 1, children: [{type: "text", version: 1, text}]}]}});

describe("site signature", () => {
    it("adds no space under its line, so the footer is as tall as with the platform's line", () => {
        const style = document.createElement("style");
        style.textContent = readFileSync(join(__dirname, "../../../styles/rich-text-view.css"), "utf8");
        document.head.append(style);
        const view = render(<div className="ib-footer__signature"><EventRichTextView value={line("Кафедра")} /></div>);
        expect(getComputedStyle(view.getByText("Кафедра").closest("p")!).marginBottom).toBe("0px");
    });
});
