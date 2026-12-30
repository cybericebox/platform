import {colorContrast, mix, parseColor, readable} from "@/components/event/manage/deriveTheme";

type Theme = {Brand: string; Accent?: string; AccentLight: string; AccentDark: string; AccentLive: string};

const white = "#FFFFFF";
const ink = "#16152B";
// The lightest grounds a colored word stands on, one for each theme: paper in the light one, a raised card in the dark
// one (the dark neutrals take a quarter of the brand).
const lightGround: [number, number, number] = [247, 247, 249];
const darkGround: [number, number, number] = [88, 87, 90];
// The fill of the main button in the dark theme.
const darkAction: [number, number, number] = [230, 230, 238];

// What is written on the brand: white, and dark when white cannot be read on it.
function onColor(brand: string): string {
    if ((colorContrast(brand, white) ?? 21) >= 4.5) return white;
    return (colorContrast(brand, ink) ?? 0) >= 4.5 ? ink : "#000000";
}

// The brand the dark neutrals are tinted with: a light one is deepened, or the dark theme would not be dark.
function shade(brand: [number, number, number]): [number, number, number] {
    for (let step = 0; step <= 50; step++) {
        const candidate = mix(brand, [0, 0, 0], step * 0.02);
        if ((colorContrast(toHex(candidate), white) ?? 21) >= 7) return candidate;
    }
    return [0, 0, 0];
}

const toHex = (color: [number, number, number]) => `#${color.map(value => value.toString(16).padStart(2, "0")).join("")}`.toUpperCase();

// The one place that turns the two colors of an event into the inputs of the tokens. The brand paints the menu and the
// buttons, the accent the links and what is chosen; without an accent the brand stands for it. Every colored word is
// kept at 4.5:1 on its ground.
export function themeVars(theme: Theme): Record<`--ev-${string}`, string> {
    const brand = parseColor(theme.Brand);
    if (!brand) return {"--ev-brand": theme.Brand, "--ev-accent-light": theme.AccentLight, "--ev-accent-dark": theme.AccentDark, "--ev-accent-live": theme.AccentLive};
    const accent = parseColor(theme.Accent ?? "");
    const on = onColor(theme.Brand);
    const deep = shade(brand);
    return {
        "--ev-brand": theme.Brand,
        "--ev-on-brand": on,
        // The quietest words on the brand are a mix with white; a mix with dark would fade them out.
        ...(on === white ? {} : {"--ev-on-brand-3": on}),
        "--ev-brand-ink": readable(brand, darkAction),
        "--ev-brand-shade": toHex(deep),
        "--ev-accent-light": readable(accent ?? brand, lightGround),
        "--ev-accent-dark": accent ? readable(accent, mix(darkGround, deep, 0.25)) : "#E6E6EE",
        // The server's own, readable on the brand; without an accent it is white, which a light brand cannot carry.
        "--ev-accent-live": !accent && on !== white ? on : theme.AccentLive,
    };
}
