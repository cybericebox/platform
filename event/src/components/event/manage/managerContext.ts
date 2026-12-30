"use client";

import {createContext, useContext} from "react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {needSecondFactor} from "@/lib/secondFactorNeeded";

// The event and the caller's access inside the /manage panel (ManagerShell provides it).
export const ManagerContext = createContext<{event: PublicEventInfo; canManage: boolean; canExport: boolean; keys?: string[]; inactive?: string[];
    // The stream of the run is open: what it names is read again when it changes, so the pages ask for it rarely.
    runLive?: boolean} | null>(null);

// Whether the caller holds an event key (the key a button's route is declared with). An older backend sends no list: then
// whoever may manage may do, as before.
export function useHasKey(): (key: string) => boolean {
    const context = useContext(ManagerContext);
    return key => context?.keys ? context.keys.includes(key) : !!context?.canManage;
}

// Exports and report downloads take the data out of the system: the owner, write moderators and platform admins
// (CanExport of /manage/access, the same rule as the export routes), never a viewer or an admin viewer, who read the
// same data on the screen (owner rulings 2026-10-19). Outside the panel nothing is exported.
export function useCanExport(): boolean {
    const context = useContext(ManagerContext);
    // A right that waits for a second factor keeps its button (useExportGate says what is missing).
    return !!context && (context.canExport || !!context.inactive?.includes(EXPORT_RIGHT));
}

const EXPORT_RIGHT = "event.export";

// Whether a right of the caller waits for a second factor.
export function useWaitsSecondFactor(): (right: string) => boolean {
    const context = useContext(ManagerContext);
    return right => !!context?.inactive?.includes(right);
}

// What an export button does: with the right asleep it opens the dialog about the second factor and sends nothing.
export function useExportGate(): <T>(run: () => T) => () => T | void {
    const waits = useWaitsSecondFactor();
    return <T,>(run: () => T) => () => waits(EXPORT_RIGHT) ? needSecondFactor() : run();
}

// The keys of the page of the jury (the entry, the cases, the decision): what a juror who is no organiser holds in the panel, and no
// more. Such a caller sees that page and nothing else of it.
const JURY_PAGE_KEYS = ["event.read", "event.stats.sensitive.read", "event.verdicts.decide"];
export const JURY_HOME = "/manage/fairplay";
export function isJuryView(keys: string[] | undefined): boolean {
    return !!keys && keys.includes("event.verdicts.decide") && keys.every(key => JURY_PAGE_KEYS.includes(key));
}
