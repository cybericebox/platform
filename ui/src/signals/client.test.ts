import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {createSignals, fallbackRetryMs, openDelayMs, staleMs, type Channel, type Locks, type SignalsEnv, type Stream} from "./client";

// One browser: the streams it opened, a channel between its tabs and one lock.
function browser() {
    const streams: FakeStream[] = [];
    const channels = new Set<Channel>();
    let holder: {reject: (reason: unknown) => void} | null = null;
    const waiting: (() => void)[] = [];
    const next = () => { if (!holder) waiting.shift()?.(); };
    const locks: Locks = {
        request: (_name, options, run) => new Promise((resolve, reject) => {
            const take = () => {
                const own = {reject};
                holder = own;
                void run().then(() => { if (holder === own) { holder = null; resolve(undefined); next(); } });
            };
            if (options.steal) { holder?.reject(new Error("stolen")); holder = null; take(); return; }
            waiting.push(take);
            options.signal?.addEventListener("abort", () => {
                const at = waiting.indexOf(take);
                if (at >= 0) { waiting.splice(at, 1); reject(new Error("aborted")); }
            });
            queueMicrotask(next);
        }),
    };
    const tab = () => {
        let visible = true;
        const listeners: (() => void)[] = [];
        const env: SignalsEnv = {
            stream: url => { const stream = new FakeStream(url); streams.push(stream); return stream; },
            channel: () => {
                const own: Channel = {
                    onmessage: null,
                    postMessage: message => { for (const other of channels) if (other !== own) queueMicrotask(() => other.onmessage?.({data: structuredClone(message)})); },
                    close: () => { channels.delete(own); },
                };
                channels.add(own);
                return own;
            },
            locks,
            visible: () => visible,
            onVisibility: listener => { listeners.push(listener); return () => {}; },
            random: Math.random,
        };
        const signals = createSignals({scope: "event:1", url: names => `/signals/live?want=${names.join(",")}`, env});
        return {signals, show: (value: boolean) => { visible = value; listeners.forEach(listener => listener()); }};
    };
    return {tab, streams, open: () => streams.filter(stream => !stream.closed)};
}

class FakeStream implements Stream {
    closed = false;
    onerror: (() => void) | null = null;
    private listeners = new Map<string, (message: {data: string}) => void>();
    constructor(public url: string) {}
    addEventListener(name: string, listener: (message: {data: string}) => void) { this.listeners.set(name, listener); }
    close() { this.closed = true; }
    say(name: string, data: unknown) { this.listeners.get(name)?.({data: JSON.stringify(data)}); }
}

const listen = () => ({changed: vi.fn(), live: vi.fn()});
const settle = async () => { await vi.advanceTimersByTimeAsync(openDelayMs + 50); };

describe("the stream of signals", () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it("is one for the tabs of a site, and every tab hears it", async () => {
        const b = browser();
        const one = b.tab(), two = b.tab();
        const first = listen(), second = listen();
        one.signals.watch("run", first);
        two.signals.watch("run", second);
        two.signals.watch("pulse", listen());
        await settle();
        expect(b.open()).toHaveLength(1);
        expect(b.open()[0]!.url).toBe("/signals/live?want=pulse,run");
        b.open()[0]!.say("hello", {Revisions: {run: "r1", pulse: "p1"}});
        await settle();
        expect(first.live).toHaveBeenLastCalledWith(true);
        expect(second.live).toHaveBeenLastCalledWith(true);
        expect(first.changed).not.toHaveBeenCalled();
        b.open()[0]!.say("signal", {Name: "run", Rev: "r2"});
        await settle();
        expect(first.changed).toHaveBeenCalledTimes(1);
        expect(second.changed).toHaveBeenCalledTimes(1);
    });

    it("spreads the reads of a change and keeps them apart", async () => {
        const b = browser();
        const listener = listen();
        b.tab().signals.watch("results", listener);
        await settle();
        const say = (rev: string) => b.open()[0]!.say("signal", {Name: "results", Rev: rev, SpreadMs: 10_000, GapMs: 30_000});
        const wait = async (ms: number) => {
            for (let left = ms; left > 0; left -= 10_000) { await vi.advanceTimersByTimeAsync(Math.min(left, 10_000)); b.open()[0]!.say("heartbeat", {}); }
        };
        b.open()[0]!.say("hello", {Revisions: {results: "s1"}});
        say("s2");
        await wait(10_000);
        expect(listener.changed).toHaveBeenCalledTimes(1);
        // many changes within the gap are one read at its end
        say("s3");
        say("s4");
        await wait(15_000);
        expect(listener.changed).toHaveBeenCalledTimes(1);
        await wait(30_000);
        expect(listener.changed).toHaveBeenCalledTimes(2);
    });

    it("passes to another tab when its tab is hidden, and reads what moved in between", async () => {
        const b = browser();
        const one = b.tab(), two = b.tab();
        const first = listen(), second = listen();
        one.signals.watch("run", first);
        two.signals.watch("run", second);
        await settle();
        b.open()[0]!.say("hello", {Revisions: {run: "r1"}});
        await settle();
        one.show(false);
        await settle();
        expect(b.streams).toHaveLength(2);
        expect(b.open()).toHaveLength(1);
        b.open()[0]!.say("hello", {Revisions: {run: "r2"}});
        await settle();
        expect(second.changed).toHaveBeenCalledTimes(1);
        two.show(false);
        await settle();
        expect(b.open()).toHaveLength(0);
    });

    it("leaves a refused name, and a server without the stream, to the page's own clock", async () => {
        const b = browser();
        const listener = listen(), refused = listen();
        const tab = b.tab();
        tab.signals.watch("run", listener);
        tab.signals.watch("pulse", refused);
        await settle();
        b.open()[0]!.say("hello", {Revisions: {run: "r1"}});
        expect(refused.live).not.toHaveBeenCalledWith(true);
        // a 404: the browser only says "error", again and again
        for (let failure = 0; failure < 4; failure++) {
            b.open()[0]!.onerror?.();
            expect(listener.live).toHaveBeenLastCalledWith(false);
            await vi.advanceTimersByTimeAsync(fallbackRetryMs * 1.3);
        }
        expect(b.open()).toHaveLength(1);
        expect(listener.changed).not.toHaveBeenCalled();
    });

    it("reopens a silent stream", async () => {
        const b = browser();
        b.tab().signals.watch("run", listen());
        await settle();
        b.open()[0]!.say("hello", {Revisions: {run: "r1"}});
        await vi.advanceTimersByTimeAsync(staleMs + 10_000);
        expect(b.streams.length).toBeGreaterThan(1);
    });

    it("ends in every tab on sign-out and on a dead session", async () => {
        const b = browser();
        const one = b.tab(), two = b.tab();
        const second = listen();
        one.signals.watch("run", listen());
        two.signals.watch("run", second);
        await settle();
        b.open()[0]!.say("hello", {Revisions: {run: "r1"}});
        await settle();
        one.signals.signedOut();
        await settle();
        expect(b.open()).toHaveLength(0);
        expect(second.live).toHaveBeenLastCalledWith(false);

        const other = browser();
        other.tab().signals.watch("run", listen());
        await settle();
        other.open()[0]!.say("bye", {Reason: "session"});
        await vi.advanceTimersByTimeAsync(120_000);
        expect(other.open()).toHaveLength(0);
    });
});
