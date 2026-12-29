import type {PublicEventInfo} from "@/types/publicEventInfo";
import {themeVars} from "@/utils/themeVars";

// The event colours for a page whose server render could not know them, or that has just changed them.
export function applyEventTheme(theme: PublicEventInfo["Theme"]) {
    const style = document.documentElement.style;
    style.removeProperty("--ev-on-brand-3");
    for (const [name, value] of Object.entries(themeVars(theme))) style.setProperty(name, value);
}
