import {describe, expect, it} from "vitest";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {liveBrandClean, liveBrandStyle, liveBrandWarnings, liveBranded} from "./liveBrand";

const event = {Theme: {Brand: "#211A52"}} as PublicEventInfo;

describe("liveBrand", () => {
    it("a screen without a brand keeps the theme", () => {
        expect(liveBranded(undefined)).toBe(false);
        expect(liveBranded({})).toBe(false);
        expect(liveBrandStyle(undefined, "dark", event)).toEqual({});
        expect(liveBrandWarnings({}, "dark", event)).toEqual([]);
    });

    it("derives the other colours from the three set ones", () => {
        const style = liveBrandStyle({background: "#102030", text: "#F0F0F0", accent: "#FFCC00"}, "dark", event) as Record<string, string>;
        expect(style["--live-bg"]).toBe("#102030");
        expect(style["--live-ink"]).toBe("#F0F0F0");
        expect(style["--live-accent"]).toBe("#FFCC00");
        expect(style["--live-line"]).toContain("var(--live-ink)");
        expect(style["--live-logo-filter"]).toBe("brightness(0) invert(1)");
    });

    it("picks readable text for a background without text", () => {
        const light = liveBrandStyle({background: "#FFFFFF"}, "dark", event) as Record<string, string>;
        expect(light["--live-ink"]).toBe("#16152B");
        expect(light["--live-logo-filter"]).toBe("brightness(0)");
    });

    it("lays the picture under a layer of the background colour", () => {
        const style = liveBrandStyle({background: "#000000", image: "https://example.com/a.png", shade: 60}, "dark", event) as Record<string, string>;
        expect(style.backgroundImage).toContain("60%");
        expect(style.backgroundImage).toContain("https://example.com/a.png");
        expect(liveBrandStyle({image: "javascript:alert(1)"}, "dark", event)).not.toHaveProperty("backgroundImage");
    });

    it("warns about low contrast", () => {
        expect(liveBrandWarnings({background: "#101010", text: "#202020", accent: "#101010"}, "dark", event)).toEqual(["text", "accent"]);
        expect(liveBrandWarnings({background: "#101010", text: "#FFFFFF", accent: "#FFCC00"}, "dark", event)).toEqual([]);
    });

    it("drops empty parts", () => {
        expect(liveBrandClean({background: "", shade: 40})).toBeUndefined();
        expect(liveBrandClean({background: "#000000", image: "", shade: 40})).toEqual({background: "#000000"});
        expect(liveBrandClean({image: "https://example.com/a.png", shade: 40})).toEqual({image: "https://example.com/a.png", shade: 40});
    });
});
