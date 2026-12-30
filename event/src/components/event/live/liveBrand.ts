import type {CSSProperties} from "react";
import type {LiveBrand, LiveLayout} from "@/api/manageLive";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {colorContrast} from "@/components/event/manage/deriveTheme";
import {liveAccentContrastMin, liveHex, liveTextContrastMin} from "./liveColors";
import {liveLogoURL} from "./liveLayout";
import {themeVars} from "@/utils/themeVars";

// The look of one screen. The organizer sets a background, a text colour and
// an accent, optionally a picture (darkened with the background colour) and
// a logo; the dim text, lines and tiles are mixed from them, so a screen
// without a brand looks as the event theme says.

export const liveShadeMax = 90;
export const liveShadeDefault = 50;

// Over a picture the muted text is stronger: it lies on a place the organizer cannot see from the settings.
const derivedOverImage = {
    "--live-dim": "color-mix(in srgb, var(--live-bg), var(--live-ink) 88%)",
    "--live-faint": "color-mix(in srgb, var(--live-bg), var(--live-ink) 74%)",
};
export const liveImageFaint = 0.74;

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
export function liveThemeText(mode: LiveLayout["theme"], event: PublicEventInfo): string {
    if (mode === "light") return "#16152B";
    return themeVars(event.Theme)["--ev-on-brand"] ?? "#FFFFFF";
}

// CSS variables of the canvas for a brand. Without a picture the colour is
// the background; with one the picture lies under a layer of the background
// colour, `shade` per cent thick.
export function liveBrandStyle(brand: LiveBrand | undefined, mode: LiveLayout["theme"], event: PublicEventInfo): CSSProperties {
    if (!liveBranded(brand)) return {};
    const background = liveHex(brand.background) ?? liveThemeBackground(mode, event);
    const text = liveHex(brand.text) ?? (brand.background ? (lightInk(background) ? "#16152B" : "#FFFFFF") : liveThemeText(mode, event));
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
        const panel = liveImagePanel(background, text, shade);
        Object.assign(style, derivedOverImage);
        style["--live-panel"] = `${Math.round(panel.alpha * 100)}%`;
        style.backgroundImage = `linear-gradient(${veil}, ${veil}), url("${image.replace(/["\\\n]/g, "")}")`;
        style.backgroundSize = "cover";
        style.backgroundPosition = "center";
    }
    return style as CSSProperties;
}

// A block over a picture lies on a layer of the background colour (“panel”), as thick as the text needs: the dimmed
// text (--live-faint, the weakest, 74% of the text colour over a picture) must keep 4.5:1 to the worst place under the veil, the lightest,
// the darkest and the middle one. A picture that cannot be made readable even under the thickest layer is warned about.
export const livePanelMax = 0.85;
// Thicker than this hides most of the picture.
const livePanelHeavy = 0.6;

function rgb(hex: string): [number, number, number] {
    const value = hex.replace("#", "");
    return [0, 2, 4].map(at => parseInt(value.slice(at, at + 2), 16)) as [number, number, number];
}

// Alpha blending in sRGB, as CSS color-mix does: `part` of `top` over `bottom`.
function blend(top: string, bottom: string, part: number): string {
    const [a, b] = [rgb(top), rgb(bottom)];
    return "#" + a.map((channel, index) => Math.round(channel * part + b[index] * (1 - part)).toString(16).padStart(2, "0")).join("");
}

// The layer (0..livePanelMax) a block needs over a picture, and whether it is enough.
export function liveImagePanel(background: string, text: string, shade: number): {alpha: number; enough: boolean} {
    const dim = blend(text, background, liveImageFaint);
    const veiled = ["#FFFFFF", "#808080", "#000000"].map(pixel => blend(background, pixel, shade));
    for (let alpha = 0; alpha <= livePanelMax + 1e-9; alpha += 0.05) {
        if (veiled.every(under => (colorContrast(dim, blend(background, under, alpha)) ?? 21) >= liveTextContrastMin)) return {alpha: Math.round(alpha * 100) / 100, enough: true};
    }
    return {alpha: livePanelMax, enough: false};
}

export type LiveBrandWarning = "text" | "accent" | "image";

// Colours that read badly on the background: text below 4.5:1, the accent
// below 3:1. A picture is judged by the colour laid over it.
export function liveBrandWarnings(brand: LiveBrand | undefined, mode: LiveLayout["theme"], event: PublicEventInfo): LiveBrandWarning[] {
    if (!liveBranded(brand)) return [];
    const style = liveBrandStyle(brand, mode, event) as Record<string, string>;
    const background = style["--live-bg"], text = style["--live-ink"], accent = style["--live-accent"];
    const warnings: LiveBrandWarning[] = [];
    if ((colorContrast(text, background) ?? 21) < liveTextContrastMin) warnings.push("text");
    if ((colorContrast(accent, background) ?? 21) < liveAccentContrastMin) warnings.push("accent");
    // A picture: the dimmed text must stay readable over its lightest place.
    if (brand.image && liveLogoURL(brand.image)) {
        const panel = liveImagePanel(background, text, Math.min(liveShadeMax, Math.max(0, brand.shade ?? liveShadeDefault)) / 100);
        if (!panel.enough || panel.alpha > livePanelHeavy) warnings.push("image");
    }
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
