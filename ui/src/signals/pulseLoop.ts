// The header pulse of a site (banners and inbox), one loop per tab and scope. With the signals watching it, it is
// asked when they say so and once in a long while; without them every half a minute while the tab is visible, and
// once at once when the tab is seen again, focused, back online or the server is back.
import type {Signals} from "./client";

export const pulseIntervalMs = 30_000;
export const pulseJitter = 0.2;
export const pulseMinGapMs = 5_000;
export const pulseSafetyMs = 300_000;

// The wait to the next pulse: the interval ± the jitter; random is in [0, 1].
export function pulseWait(random: number = Math.random(), interval: number = pulseIntervalMs): number {
    return Math.round(interval * (1 - pulseJitter + 2 * pulseJitter * random));
}

export type PulseLoop<P> = {
    // The listener gets the latest known pulse at once (if any) and every later one. The loop runs while it has
    // listeners.
    subscribe(listener: (pulse: P) => void): () => void;
    // One pulse now; force passes the gap between pulses (the person's own action, a signal).
    now(force?: boolean): void;
    latest(): P | null;
};

export type PulseOptions<P> = {
    // null: an answer that is not a pulse.
    fetch: () => Promise<P | null>;
    // Tells when the server is back after an outage.
    restored?: (listener: () => void) => () => void;
    // The stream of signals of this scope, watched while the pulse says somebody is signed in.
    signals?: () => Signals | null;
    signedIn?: (pulse: P) => boolean;
};

const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

export function createPulseLoop<P>({fetch, restored, signals, signedIn}: PulseOptions<P>): PulseLoop<P> {
    const listeners = new Set<(pulse: P) => void>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight = false;
    let again = false;
    let lastAt = -Infinity;
    let last: P | null = null;
    let live = false;
    let unwatch: (() => void) | null = null;
    let detach: (() => void) | null = null;

    const clear = () => {
        clearTimeout(timer);
        timer = undefined;
    };
    const schedule = () => {
        clear();
        if (listeners.size === 0 || hidden()) return;
        timer = setTimeout(() => { timer = undefined; run(false); }, pulseWait(Math.random(), live ? pulseSafetyMs : pulseIntervalMs));
    };
    const stopWatching = () => {
        unwatch?.();
        unwatch = null;
        live = false;
    };
    const follow = (pulse: P) => {
        if (!signals || !signedIn?.(pulse)) {
            stopWatching();
            return;
        }
        unwatch ??= signals()?.watch("pulse", {
            changed: () => run(true),
            live: next => {
                live = next;
                if (!inFlight) schedule();
            },
        }) ?? null;
    };

    function run(force: boolean) {
        if (listeners.size === 0 || hidden()) return;
        if (inFlight) {
            // What is on its way may have been read before the reason for this one.
            if (force) again = true;
            return;
        }
        if (!force && Date.now() - lastAt < pulseMinGapMs) return;
        inFlight = true;
        lastAt = Date.now();
        clear();
        fetch()
            .then(pulse => {
                if (pulse === null || listeners.size === 0) return;
                last = pulse;
                follow(pulse);
                for (const listener of [...listeners]) {
                    try { listener(pulse); } catch { /* one listener never breaks the others */ }
                }
            })
            .catch(() => { /* a pulse outage never blocks the page; the next one retries */ })
            .finally(() => {
                inFlight = false;
                if (again) {
                    again = false;
                    run(true);
                } else schedule();
            });
    }

    const wake = () => {
        if (hidden()) {
            clear();
            return;
        }
        run(false);
        if (!inFlight && timer === undefined) schedule();
    };

    function attach() {
        document.addEventListener("visibilitychange", wake);
        window.addEventListener("focus", wake);
        window.addEventListener("online", wake);
        const unsubscribe = restored?.(() => run(true));
        detach = () => {
            document.removeEventListener("visibilitychange", wake);
            window.removeEventListener("focus", wake);
            window.removeEventListener("online", wake);
            unsubscribe?.();
        };
    }

    return {
        subscribe(listener) {
            const first = listeners.size === 0;
            listeners.add(listener);
            if (first) {
                attach();
                run(true);
            } else if (last !== null) listener(last);
            return () => {
                listeners.delete(listener);
                if (listeners.size > 0) return;
                clear();
                stopWatching();
                detach?.();
                detach = null;
                last = null;
            };
        },
        now: (force = false) => run(force),
        latest: () => last,
    };
}
