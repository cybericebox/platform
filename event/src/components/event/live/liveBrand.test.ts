import {describe, expect, it} from "vitest";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {liveBrandClean, liveBrandStyle, liveBrandWarnings, liveBranded, liveImagePanel} from "./liveBrand";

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

    it("lays a layer under the blocks as thick as the dimmed text needs over the lightest place of the picture", () => {
        // A thick veil of a dark colour needs no layer; a thin one over a light text colour does.
        expect(liveImagePanel("#000000", "#FFFFFF", 0.9)).toEqual({alpha: 0, enough: true});
        expect(liveImagePanel("#0E1B3A", "#F4F6FF", 0.9).alpha).toBeLessThan(liveImagePanel("#0E1B3A", "#F4F6FF", 0.2).alpha);
        const thin = liveImagePanel("#0E1B3A", "#F4F6FF", 0.2);
        expect(thin.enough).toBe(true);
        expect(thin.alpha).toBeGreaterThan(0.3);
        const style = liveBrandStyle({background: "#0E1B3A", text: "#F4F6FF", image: "https://example.com/a.png", shade: 20}, "dark", event) as Record<string, string>;
        expect(style["--live-panel"]).toBe(`${Math.round(thin.alpha * 100)}%`);
        expect(liveBrandStyle({background: "#0E1B3A"}, "dark", event)).not.toHaveProperty("--live-panel");
    });

    it("warns when the picture needs a heavy layer under the text", () => {
        const light = {background: "#0E1B3A", text: "#F4F6FF", image: "https://example.com/a.png"};
        expect(liveBrandWarnings({...light, shade: 90}, "dark", event)).toEqual([]);
        expect(liveBrandWarnings({...light, shade: 0}, "dark", event)).toContain("image");
        // The dimmed text of a mid-grey text on a light background cannot be saved by any layer.
        expect(liveImagePanel("#FFFFFF", "#9A9A9A", 0).enough).toBe(false);
    });

    it("drops empty parts", () => {
        expect(liveBrandClean({background: "", shade: 40})).toBeUndefined();
        expect(liveBrandClean({background: "#000000", image: "", shade: 40})).toEqual({background: "#000000"});
        expect(liveBrandClean({image: "https://example.com/a.png", shade: 40})).toEqual({image: "https://example.com/a.png", shade: 40});
    });
});
