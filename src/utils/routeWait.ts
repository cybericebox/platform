/**
 * A page of the event is rendered on the server: while the next one is on the way, the old one stays on the screen. This
 * tells the frame that something is being waited for. The router reports the start (instrumentation-client); the arrival
 * is the address of the page on the screen changing.
 */
export const WAIT_SHOWN_AFTER_MS = 300;
// A navigation that ends where it started (a redirect back) never changes the address: the sign does not stay for ever.
export const WAIT_GIVEN_UP_AFTER_MS = 30_000;

let shown: string | null = null;
let waiting = false;
let timers: ReturnType<typeof setTimeout>[] = [];
const listeners = new Set<() => void>();

function set(next: boolean) {
    if (next === waiting) return;
    waiting = next;
    listeners.forEach(listener => listener());
}

function stop() {
    timers.forEach(clearTimeout);
    timers = [];
    set(false);
}

export function routeStarted(url: string) {
    const path = new URL(url, window.location.href).pathname;
    timers.forEach(clearTimeout);
    // the same page (a filter, a tab) has nothing to wait for; the projector's screen carries no signs
    if (path === shown || path === "/live" || shown === "/live") return stop();
    timers = [setTimeout(() => set(true), WAIT_SHOWN_AFTER_MS), setTimeout(stop, WAIT_GIVEN_UP_AFTER_MS)];
}

export function routeShown(path: string) {
    shown = path;
    stop();
}

export const isRouteWaiting = () => waiting;

export function subscribeRouteWait(listener: () => void) {
    listeners.add(listener);
    return () => {listeners.delete(listener);};
}
