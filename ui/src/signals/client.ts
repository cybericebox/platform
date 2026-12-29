// The one stream of signals of a site ("read this again"), one per browser and site address: the visible tab that
// holds the lock opens it and tells the other tabs over a channel. Without locks or a channel each visible tab opens
// its own. A name that is not live (no stream, refused, a server without the stream) is asked by its page as before.

export type SignalListener = {
    // The read behind the name may answer otherwise: read it again, now.
    changed: () => void;
    // Whether the stream watches the name now; while it does not, the page asks by its own clock.
    live?: (live: boolean) => void;
    // The stream has just proved that what was read is still current.
    alive?: () => void;
};

export type Signals = {
    watch(name: string, listener: SignalListener): () => void;
    // Signed out here: every tab of the site closes the stream and forgets what it has seen.
    signedOut(): void;
    close(): void;
};

export type Stream = {
    addEventListener(name: string, listener: (message: {data: string}) => void): void;
    onerror: (() => void) | null;
    close(): void;
};
export type Channel = {postMessage(message: unknown): void; onmessage: ((message: {data: unknown}) => void) | null; close(): void};
export type Locks = {
    request(name: string, options: {signal?: AbortSignal; steal?: boolean}, run: () => Promise<void>): Promise<unknown>;
};
export type SignalsEnv = {
    stream?: (url: string) => Stream;
    channel?: (name: string) => Channel;
    locks?: Locks;
    visible: () => boolean;
    onVisibility: (listener: () => void) => () => void;
    random: () => number;
};

type Message =
    | {t: "want"; tab: string; names: string[]}
    | {t: "gone"; tab: string}
    | {t: "who"}
    | {t: "hello"; revisions: Record<string, string>}
    | {t: "signal"; name: string; rev: string; pace: Pace}
    | {t: "down"; fallback: boolean}
    | {t: "beat"}
    | {t: "signout"};

export const openDelayMs = 300;
export const staleMs = 30_000;
export const silentLeaderMs = 45_000;
export const fallbackRetryMs = 30_000;
// A first revision that arrives this long after the page asked for a name may have missed a change: read once.
export const lateHelloMs = 5_000;
const failureLimit = 3;

const reconnectMs = (failures: number) => Math.min(30_000, 1000 * 2 ** Math.max(0, failures - 1));

export function browserEnv(): SignalsEnv | null {
    if (typeof window === "undefined" || typeof EventSource === "undefined") return null;
    const locks = (navigator as {locks?: Locks}).locks;
    return {
        stream: url => new EventSource(url, {withCredentials: true}) as unknown as Stream,
        channel: typeof BroadcastChannel === "undefined" ? undefined : name => new BroadcastChannel(name) as unknown as Channel,
        locks,
        visible: () => document.visibilityState !== "hidden",
        onVisibility: listener => {
            document.addEventListener("visibilitychange", listener);
            window.addEventListener("online", listener);
            window.addEventListener("pagehide", listener);
            return () => {
                document.removeEventListener("visibilitychange", listener);
                window.removeEventListener("online", listener);
                window.removeEventListener("pagehide", listener);
            };
        },
        random: Math.random,
    };
}

// How the server asks a change to be read: each tab at a random moment within spread, and no sooner than gap after the
// last time. Changes that come meanwhile are read by the same one.
type Pace = {spreadMs: number; gapMs: number};
const atOnce: Pace = {spreadMs: 0, gapMs: 0};

type Watched = {listener: SignalListener; rev?: string; since: number; live: boolean; readAt: number; timer?: ReturnType<typeof setTimeout>};

export function createSignals({scope, url, env}: {scope: string; url: (names: string[]) => string | null; env: SignalsEnv}): Signals {
    const tab = env.random().toString(36).slice(2);
    const shared = !!env.locks && !!env.channel;
    const channel = shared ? env.channel!(`cib-signals:${scope}`) : null;
    const watched = new Map<string, Set<Watched>>();
    // What the other tabs want, and the last revisions known (a new tab learns them from the leader).
    const others = new Map<string, string[]>();
    let revisions: Record<string, string> = {};
    let source: Stream | null = null;
    let opened = "";
    let leader = false;
    let release: (() => void) | null = null;
    let asking: AbortController | null = null;
    let failures = 0;
    let over = false;
    let closed = false;
    let lastHeard = Date.now();
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setInterval> | undefined;
    let spokeAt = 0;

    const post = (message: Message) => channel?.postMessage(message);
    const ownNames = () => [...watched.keys()];
    const allNames = () => [...new Set([...ownNames(), ...[...others.values()].flat()])].sort();

    const setLive = (entry: Watched, live: boolean) => {
        if (entry.live === live) return;
        entry.live = live;
        entry.listener.live?.(live);
    };
    const read = (entry: Watched, pace: Pace) => {
        if (entry.timer !== undefined) return;
        const wait = Math.max(Math.round(env.random() * pace.spreadMs), entry.readAt + pace.gapMs - Date.now());
        const run = () => {
            entry.timer = undefined;
            entry.readAt = Date.now();
            entry.listener.changed();
        };
        if (wait <= 0) run();
        else entry.timer = setTimeout(run, wait);
    };
    const apply = (name: string, rev: string, pace: Pace) => {
        for (const entry of watched.get(name) ?? []) {
            const before = entry.rev;
            entry.rev = rev;
            setLive(entry, true);
            entry.listener.alive?.();
            if (before === undefined ? Date.now() - entry.since > lateHelloMs : before !== rev) read(entry, pace);
        }
    };
    const hello = (next: Record<string, string>) => {
        revisions = {...next};
        for (const [name, entries] of watched) {
            if (next[name] === undefined) entries.forEach(entry => setLive(entry, false));
            else apply(name, next[name], atOnce);
        }
    };
    const alive = () => { for (const entries of watched.values()) entries.forEach(entry => { if (entry.live) entry.listener.alive?.(); }); };
    const down = () => { for (const entries of watched.values()) entries.forEach(entry => setLive(entry, false)); };

    const closeStream = () => {
        clearTimeout(openTimer);
        openTimer = undefined;
        source?.close();
        source = null;
        opened = "";
    };
    const openLater = (delay: number) => {
        clearTimeout(openTimer);
        openTimer = setTimeout(open, delay);
    };
    function open() {
        openTimer = undefined;
        if (!leader || closed || over || !env.visible()) return;
        const names = allNames();
        const target = names.length ? url(names) : null;
        closeStream();
        if (!target) return;
        const stream = env.stream!(target);
        source = stream;
        opened = names.join(",");
        spokeAt = Date.now();
        const on = (name: string, handle: (data: Record<string, unknown>) => void) => stream.addEventListener(name, message => {
            if (source !== stream) return;
            spokeAt = Date.now();
            let data: Record<string, unknown> = {};
            try { data = JSON.parse(message.data) as Record<string, unknown>; } catch { /* a heartbeat or a broken line */ }
            handle(data);
        });
        on("hello", data => {
            failures = 0;
            const next = (data.Revisions ?? {}) as Record<string, string>;
            post({t: "hello", revisions: next});
            hello(next);
        });
        on("signal", data => {
            const message = {name: String(data.Name), rev: String(data.Rev), pace: {spreadMs: Number(data.SpreadMs) || 0, gapMs: Number(data.GapMs) || 0}};
            revisions[message.name] = message.rev;
            post({t: "signal", ...message});
            apply(message.name, message.rev, message.pace);
        });
        on("heartbeat", () => {
            post({t: "beat"});
            alive();
        });
        on("bye", data => {
            closeStream();
            post({t: "down", fallback: false});
            down();
            // Over: nothing to reopen until something of the page changes. Otherwise the new hello says what is left.
            if (data.Reason === "session") over = true;
            else openLater(Math.round(env.random() * 1000));
        });
        stream.onerror = () => { if (source === stream) fail(); };
    }
    function fail() {
        closeStream();
        failures += 1;
        post({t: "down", fallback: failures >= failureLimit});
        down();
        openLater(Math.round((0.8 + 0.4 * env.random()) * (failures < failureLimit ? reconnectMs(failures) : fallbackRetryMs)));
    }

    const lead = () => {
        leader = true;
        others.clear();
        post({t: "who"});
        openLater(openDelayMs);
    };
    const resign = () => {
        if (!leader) return;
        leader = false;
        closeStream();
        post({t: "down", fallback: false});
        down();
        release?.();
        release = null;
    };
    const ask = (steal = false) => {
        if (leader || closed || over || !env.visible() || watched.size === 0) return;
        if (!shared) { lead(); return; }
        if (asking && !steal) return;
        asking?.abort();
        const controller = new AbortController();
        asking = controller;
        env.locks!.request(`cib-signals:${scope}`, steal ? {steal: true} : {signal: controller.signal}, () => new Promise<void>(resolve => {
            if (asking !== controller || closed || !env.visible() || watched.size === 0) { resolve(); return; }
            asking = null;
            release = resolve;
            lead();
        })).catch(() => {
            // Taken over by another tab (or the wait was given up).
            if (asking === controller) asking = null;
            else if (leader) { leader = false; release = null; closeStream(); down(); }
        });
    };
    const stepBack = () => {
        asking?.abort();
        asking = null;
        resign();
    };

    if (channel) channel.onmessage = ({data}) => {
        const message = data as Message;
        if (message.t === "want" || message.t === "gone") {
            if (message.t === "want") others.set(message.tab, message.names);
            else others.delete(message.tab);
            if (!leader) return;
            const names = allNames().join(",");
            if (source && message.t === "want") {
                // A tab that wants nothing new learns what is known now; a new name reopens the stream.
                if (message.names.every(name => opened.split(",").includes(name))) post({t: "hello", revisions});
                else openLater(openDelayMs);
            } else if (!source && names) openLater(openDelayMs);
            return;
        }
        if (message.t === "who") {
            if (watched.size) post({t: "want", tab, names: ownNames()});
            return;
        }
        if (message.t === "signout") { forget(); return; }
        lastHeard = Date.now();
        if (leader) return;
        if (message.t === "hello") hello(message.revisions);
        else if (message.t === "signal") apply(message.name, message.rev, message.pace);
        else if (message.t === "down") down();
        else if (message.t === "beat") alive();
    };

    function forget() {
        over = true;
        stepBack();
        revisions = {};
        for (const entries of watched.values()) entries.forEach(entry => { entry.rev = undefined; setLive(entry, false); });
    }

    const stopVisibility = env.onVisibility(() => {
        if (!env.visible()) { stepBack(); return; }
        over = false;
        failures = 0;
        lastHeard = Date.now();
        if (leader && !source) openLater(openDelayMs);
        else ask();
    });

    const tick = () => {
        if (leader) {
            // An open stream that says nothing is dead even when the browser has not noticed.
            if (source && Date.now() - spokeAt > staleMs) fail();
        } else if (shared && env.visible() && watched.size && !over && Date.now() - lastHeard > silentLeaderMs) {
            lastHeard = Date.now();
            ask(true);
        }
    };

    return {
        watch(name, listener) {
            if (closed) return () => {};
            const entry: Watched = {listener, since: Date.now(), live: false, readAt: 0};
            const entries = watched.get(name) ?? new Set<Watched>();
            entries.add(entry);
            watched.set(name, entries);
            over = false;
            watchdog ??= setInterval(tick, 5_000);
            if (revisions[name] !== undefined) { entry.rev = revisions[name]; setLive(entry, true); }
            post({t: "want", tab, names: ownNames()});
            if (leader) { if (!opened.split(",").includes(name)) openLater(openDelayMs); }
            else { lastHeard = Date.now(); ask(); }
            return () => {
                clearTimeout(entry.timer);
                entries.delete(entry);
                if (entries.size) return;
                watched.delete(name);
                post(watched.size ? {t: "want", tab, names: ownNames()} : {t: "gone", tab});
                if (watched.size === 0) {
                    // Nothing of this tab: another one that wants something takes the lock.
                    stepBack();
                    clearInterval(watchdog);
                    watchdog = undefined;
                }
            };
        },
        signedOut() {
            post({t: "signout"});
            forget();
        },
        close() {
            closed = true;
            post({t: "gone", tab});
            stepBack();
            clearInterval(watchdog);
            stopVisibility();
            channel?.close();
        },
    };
}

const sites = new Map<string, Signals>();

// The one client of a scope (an event, or the account) in this tab; null outside a browser.
export function signalsFor(scope: string, url: (names: string[]) => string | null): Signals | null {
    let signals = sites.get(scope);
    if (!signals) {
        const env = browserEnv();
        if (!env) return null;
        signals = createSignals({scope, url, env});
        sites.set(scope, signals);
    }
    return signals;
}

export function signalsSignedOut(): void {
    sites.forEach(signals => signals.signedOut());
}
