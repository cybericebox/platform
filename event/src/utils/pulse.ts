import {getPulse, type Pulse} from "@/api/pulse";
import {jitter} from "./jitter";

// One pulse loop per tab and event, shared by the banner bar and the inbox button.
// Every ~30 s (±20 %) while the tab is visible; paused when hidden; one immediate
// pulse when the tab becomes visible, gets focus or goes online (at most once per 5 s).
export const PULSE_INTERVAL_MS = 30_000;
export const PULSE_MIN_GAP_MS = 5_000;

export type PulseListener = (pulse: Pulse) => void;

export type PulseLoop = {
    subscribe(listener: PulseListener): () => void;
    /** One pulse now (a local change such as «inbox updated»); joins one already in flight. */
    now(): void;
    /** While held the loop asks by its period no more (the signals say when); the answer releases it. */
    hold(): () => void;
};

export function createPulseLoop(fetchPulse: () => Promise<Pulse>, random: () => number = Math.random): PulseLoop {
    const listeners = new Set<PulseListener>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let inFlight = false;
    let rerun = false;
    let startedAt = -Infinity;
    let last: Pulse | null = null;
    let held = 0;

    const visible = () => document.visibilityState !== "hidden";
    const unschedule = () => { if (timer !== undefined) { clearTimeout(timer); timer = undefined; } };
    const schedule = () => {
        unschedule();
        if (!running || !visible() || held > 0) return;
        timer = setTimeout(() => { timer = undefined; if (visible()) void run(); }, jitter(PULSE_INTERVAL_MS, random));
    };

    async function run(): Promise<void> {
        if (!running) return;
        if (inFlight) { rerun = true; return; }
        inFlight = true;
        startedAt = Date.now();
        unschedule();
        try {
            const pulse = await fetchPulse();
            if (running) {
                last = pulse;
                for (const listener of [...listeners]) listener(pulse);
            }
        } catch { /* a failed pulse is skipped; the next one asks again */ }
        finally {
            inFlight = false;
            if (rerun && running) { rerun = false; void run(); } else schedule();
        }
    }

    const wake = () => {
        if (!running || !visible() || held > 0) return;
        if (Date.now() - startedAt >= PULSE_MIN_GAP_MS) void run(); else schedule();
    };
    const onVisibility = () => { if (visible()) wake(); else unschedule(); };

    function start() {
        running = true;
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("focus", wake);
        window.addEventListener("online", wake);
        // Left and taken up again (a frame drawn anew): a pulse on its way, or one just answered, is the answer.
        if (inFlight) return;
        if (last && Date.now() - startedAt < PULSE_MIN_GAP_MS) schedule(); else void run();
    }
    function stop() {
        running = false;
        rerun = false;
        unschedule();
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("focus", wake);
        window.removeEventListener("online", wake);
    }

    return {
        subscribe(listener) {
            listeners.add(listener);
            if (!running) start();
            // Whoever comes after the first is told what is already known.
            if (last) {
                const replay = last;
                queueMicrotask(() => { if (listeners.has(listener)) listener(replay); });
            }
            return () => {
                listeners.delete(listener);
                if (listeners.size === 0) stop();
            };
        },
        now() { void run(); },
        hold() {
            held += 1;
            unschedule();
            let released = false;
            return () => {
                if (released) return;
                released = true;
                held -= 1;
                if (held === 0 && !inFlight) schedule();
            };
        },
    };
}

const loops = new Map<string, PulseLoop>();
function loopFor(eventID: string): PulseLoop {
    let loop = loops.get(eventID);
    if (!loop) { loop = createPulseLoop(() => getPulse(eventID)); loops.set(eventID, loop); }
    return loop;
}

export function subscribePulse(eventID: string, listener: PulseListener): () => void {
    // A screen without an event (not found, no access) has nothing to ask about: the server refuses such a pulse.
    if (!eventID) return () => {};
    return loopFor(eventID).subscribe(listener);
}

export function holdPulse(eventID: string): () => void {
    return eventID ? loopFor(eventID).hold() : () => {};
}

export function pulseNow(eventID: string): void {
    loops.get(eventID)?.now();
}
