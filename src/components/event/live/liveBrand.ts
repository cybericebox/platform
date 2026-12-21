import type {CSSProperties} from "react";
import type {LiveBrand, LiveLayout} from "@/api/manageLive";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {colorContrast} from "@/components/event/manage/deriveTheme";
import {liveAccentContrastMin, liveHex, liveTextContrastMin} from "./liveColors";
import {liveLogoURL} from "./liveLayout";

// The look of one screen. The organizer sets a background, a text colour and
// an accent, optionally a picture (darkened with the background colour) and
// a logo; the dim text, lines and tiles are mixed from them, so a screen
// without a brand looks as the event theme says.

export const liveShadeMax = 90;
export const liveShadeDefault = 50;

// Lines, dimmed text and tiles are the text colour mixed into the background.
const derived = {
    "--live-dim": "color-mix(in srgb, var(--live-bg), var(--live-ink) 76%)",
    "--live-faint": "color-mix(in srgb, var(--live-bg), var(--live-ink) 55%)",
    "--live-line": "color-mix(in srgb, var(--live-bg), var(--live-ink) 18%)",
    "--live-lead": "color-mix(in srgb, var(--live-bg), var(--live-ink) 6%)",
    "--live-tile": "color-mix(in srgb, var(--live-bg), var(--live-ink) 10%)",
};

// A brand that changes how the screen looks.
export function liveBranded(brand: LiveBrand | undefined): brand is LiveBrand {
    return !!brand && !!(brand.background || brand.text || brand.accent || brand.image);
}

function lightInk(text: string): boolean {
    return (colorContrast(text, "#000000") ?? 0) > (colorContrast(text, "#FFFFFF") ?? 0);
}

// The colours the screen would have without a brand: what the contrast of an
// unset colour is measured against.
export function liveThemeBackground(mode: LiveLayout["theme"], event: PublicEventInfo): string {
    return mode === "light" ? "#F7F7F9" : liveHex(event.Theme.Brand) ?? "#211A52";
}
export function liveThemeText(mode: LiveLayout["theme"]): string {
    return mode === "light" ? "#16152B" : "#FFFFFF";
}

// CSS variables of the canvas for a brand. Without a picture the colour is
// the background; with one the picture lies under a layer of the background
// colour, `shade` per cent thick.
export function liveBrandStyle(brand: LiveBrand | undefined, mode: LiveLayout["theme"], event: PublicEventInfo): CSSProperties {
    if (!liveBranded(brand)) return {};
    const background = liveHex(brand.background) ?? liveThemeBackground(mode, event);
    const text = liveHex(brand.text) ?? (brand.background ? (lightInk(background) ? "#16152B" : "#FFFFFF") : liveThemeText(mode));
    const accent = liveHex(brand.accent) ?? text;
    const style: Record<string, string> = {
        "--live-bg": background, "--live-ink": text, "--live-accent": accent, ...derived,
        "--live-logo-filter": lightInk(text) ? "brightness(0) invert(1)" : "brightness(0)",
        "--live-logo-ink": lightInk(text) ? "rgba(255,255,255,.88)" : "rgba(22,21,43,.85)",
    };
    const image = brand.image ? liveLogoURL(brand.image) : null;
    if (image) {
        const shade = Math.min(liveShadeMax, Math.max(0, brand.shade ?? liveShadeDefault)) / 100;
        const veil = `color-mix(in srgb, ${background} ${Math.round(shade * 100)}%, transparent)`;
        style.backgroundImage = `linear-gradient(${veil}, ${veil}), url("${image.replace(/["\\\n]/g, "")}")`;
        style.backgroundSize = "cover";
        style.backgroundPosition = "center";
    }
    return style as CSSProperties;
}

export type LiveBrandWarning = "text" | "accent";

// Colours that read badly on the background: text below 4.5:1, the accent
// below 3:1. A picture is judged by the colour laid over it.
export function liveBrandWarnings(brand: LiveBrand | undefined, mode: LiveLayout["theme"], event: PublicEventInfo): LiveBrandWarning[] {
    if (!liveBranded(brand)) return [];
    const style = liveBrandStyle(brand, mode, event) as Record<string, string>;
    const background = style["--live-bg"], text = style["--live-ink"], accent = style["--live-accent"];
    const warnings: LiveBrandWarning[] = [];
    if ((colorContrast(text, background) ?? 21) < liveTextContrastMin) warnings.push("text");
    if ((colorContrast(accent, background) ?? 21) < liveAccentContrastMin) warnings.push("accent");
    return warnings;
}

// The brand without empty parts; undefined when nothing is left, so the
// layout is stored as it was before brands.
export function liveBrandClean(brand: LiveBrand): LiveBrand | undefined {
    const clean: LiveBrand = {};
    for (const key of ["background", "text", "accent", "image", "logo"] as const) if (brand[key]) clean[key] = brand[key];
    if (clean.image && brand.shade) clean.shade = brand.shade;
    return Object.keys(clean).length ? clean : undefined;
}
