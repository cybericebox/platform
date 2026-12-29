import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import type {SignalListener, Signals} from "./client";
import {createPulseLoop, pulseIntervalMs, pulseSafetyMs} from "./pulseLoop";

type Pulse = {user: boolean};

describe("the header pulse with signals", () => {
    let listener: SignalListener | null = null;
    const signals: Signals = {
        watch: (_name, next) => { listener = next; return () => { listener = null; }; },
        signedOut: () => {}, close: () => {},
    };
    beforeEach(() => { vi.useFakeTimers(); vi.spyOn(Math, "random").mockReturnValue(0.5); listener = null; });
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

    it("is watched for who is signed in only, and then asked when told", async () => {
        const fetch = vi.fn(async (): Promise<Pulse> => ({user: true}));
        const loop = createPulseLoop<Pulse>({fetch, signals: () => signals, signedIn: pulse => pulse.user});
        const stop = loop.subscribe(() => {});
        await vi.advanceTimersByTimeAsync(0);
        expect(listener).not.toBeNull();
        listener!.live!(true);
        await vi.advanceTimersByTimeAsync(pulseSafetyMs - 1);
        expect(fetch).toHaveBeenCalledTimes(1);
        listener!.changed();
        await vi.advanceTimersByTimeAsync(0);
        expect(fetch).toHaveBeenCalledTimes(2);
        listener!.live!(false);
        await vi.advanceTimersByTimeAsync(pulseIntervalMs);
        expect(fetch).toHaveBeenCalledTimes(3);
        fetch.mockResolvedValue({user: false});
        await vi.advanceTimersByTimeAsync(pulseIntervalMs);
        expect(listener).toBeNull();
        stop();
    });
});
