import {useSyncExternalStore} from "react";

// Which parts of the frame of the organizers' panel the stream of the run brings now: what it brings, nobody asks for
// by the clock. Per tab and event.
export type PanelParts = {showing: boolean; reports: boolean};
const none: PanelParts = {showing: false, reports: false};

const watched = new Map<string, PanelParts>();
const listeners = new Set<() => void>();

export function setPanelParts(eventID: string, patch: Partial<PanelParts> | null): void {
    const before = watched.get(eventID) ?? none;
    const next = patch ? {...before, ...patch} : none;
    if (next.showing === before.showing && next.reports === before.reports) return;
    watched.set(eventID, next);
    for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export function usePanelParts(eventID: string): PanelParts {
    return useSyncExternalStore(subscribe, () => watched.get(eventID) ?? none, () => none);
}
