import type {PublicEventInfo} from "@/types/publicEventInfo";

// The event colours for a page whose server render could not know them.
export function applyEventTheme(theme: PublicEventInfo["Theme"]) {
    const root = document.documentElement;
    root.style.setProperty("--ev-brand", theme.Brand);
    root.style.setProperty("--ev-accent-light", theme.AccentLight);
    root.style.setProperty("--ev-accent-dark", theme.AccentDark);
    root.style.setProperty("--ev-accent-live", theme.AccentLive);
}
