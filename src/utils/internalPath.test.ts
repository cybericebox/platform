import {describe, expect, it} from "vitest";
import {internalPath} from "./internalPath";

const here = "https://ctf.example.test/p/rules";

describe("internalPath", () => {
    it("opens this event's own pages in place", () => {
        expect(internalPath("/challenges?task=a#b", here)).toBe("/challenges?task=a#b");
        expect(internalPath("https://ctf.example.test/team", here)).toBe("/team");
        expect(internalPath("/p/rules#top", "https://ctf.example.test/team")).toBe("/p/rules#top");
    });

    it("leaves everything else to the browser", () => {
        for (const href of ["https://other.example.test/team", "http://ctf.example.test/team", "https://ctf.example.test.evil.com/x",
            "//evil.com/x", "/\\evil.com", "https://user@ctf.example.test/team", "javascript:alert(1)", "data:text/html,x",
            "mailto:a@b.c", "/api/events/self/file", "/_next/x", "/files/report.pdf", "#top", "/p/rules#top"]) {
            expect(internalPath(href, here), href).toBeNull();
        }
    });
});
