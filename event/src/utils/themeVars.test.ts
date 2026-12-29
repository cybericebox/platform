import {describe, expect, it} from "vitest";
import {colorContrast} from "@/components/event/manage/deriveTheme";
import {themeVars} from "./themeVars";

const theme = (Brand: string, Accent = "") => ({Brand, Accent, AccentLight: Brand, AccentDark: "#E6E6EE", AccentLive: "#FFFFFF"});
const contrast = (a: string, b: string) => colorContrast(a, b)!;

describe("themeVars", () => {
    it("leaves the default look as it was", () => {
        expect(themeVars(theme("#211A52"))).toEqual({"--ev-brand": "#211A52", "--ev-on-brand": "#FFFFFF", "--ev-brand-ink": "#211A52", "--ev-brand-shade": "#211A52", "--ev-accent-light": "#211A52", "--ev-accent-dark": "#E6E6EE", "--ev-accent-live": "#FFFFFF"});
    });
    it.each(["#FFD84D", "#FFFFFF", "#7F7F7F", "#0B7285", "#000000", "#E8590C"])("keeps every colored word readable for the brand %s", brand => {
        for (const accent of ["", "#FFD84D", "#0B7285", "#101010"]) {
            const vars = themeVars(theme(brand, accent));
            expect(contrast(vars["--ev-on-brand"], brand), "on brand").toBeGreaterThanOrEqual(4.5);
            expect(contrast(vars["--ev-brand-ink"], "#E6E6EE"), "on the dark button").toBeGreaterThanOrEqual(4.5);
            expect(contrast(vars["--ev-accent-light"], "#F7F7F9"), "link, light").toBeGreaterThanOrEqual(4.5);
        }
    });
    it("keeps the dark theme dark under a light brand", () => {
        expect(contrast(themeVars(theme("#FFD84D"))["--ev-brand-shade"], "#FFFFFF")).toBeGreaterThanOrEqual(7);
    });
    it("writes dark on a light brand", () => {
        expect(themeVars(theme("#FFD84D"))).toMatchObject({"--ev-on-brand": "#16152B", "--ev-on-brand-3": "#16152B"});
    });
    it("does not write white on a light brand on the live screen", () => {
        expect(themeVars(theme("#FFD84D"))["--ev-accent-live"]).toBe("#16152B");
    });
    it("colors links by the accent, not by the brand", () => {
        expect(themeVars(theme("#211A52", "#0B7285"))["--ev-accent-light"]).not.toBe("#211A52");
    });
});
