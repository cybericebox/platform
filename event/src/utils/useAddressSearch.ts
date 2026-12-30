import {useSyncExternalStore} from "react";

// The query of the address, whoever changes it: «back», a link to this very page (the router) or a replaceState here.
// Pages that keep their state in the query read it from this, so it follows without a new document.
const listeners = new Set<() => void>();
let watching = false;
// The router writes the history while React commits, where nothing may update: tell after it.
const changed = () => queueMicrotask(() => listeners.forEach(listener => listener()));

function watch() {
    if (watching) return;
    watching = true;
    for (const name of ["pushState", "replaceState"] as const) {
        const write = window.history[name];
        window.history[name] = function (this: History, ...args: Parameters<History["pushState"]>) {
            write.apply(this, args);
            changed();
        };
    }
    window.addEventListener("popstate", changed);
}

function subscribe(listener: () => void) {
    watch();
    listeners.add(listener);
    return () => {listeners.delete(listener);};
}

export function useAddressSearch(): string {
    return useSyncExternalStore(subscribe, () => window.location.search, () => "");
}

// The path and the query, for a page that keeps its place in both.
export function useAddress(): string {
    return useSyncExternalStore(subscribe, () => window.location.pathname + window.location.search, () => "");
}
