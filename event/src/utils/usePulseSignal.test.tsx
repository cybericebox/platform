// @vitest-environment jsdom
import {cleanup, renderHook, act} from "@testing-library/react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {usePulseSignal} from "./usePulseSignal";
import {subscribePulse} from "./pulse";

const getPulse = vi.fn(async () => ({Banners: "", Inbox: {Cursor: "", Unread: 0}}));
vi.mock("@/api/pulse", () => ({getPulse: () => getPulse()}));
vi.mock("@/utils/origins", () => ({apiOrigin: "https://api.test"}));

class FakeEventSource {
    static instances: FakeEventSource[] = [];
    closed = false;
    onerror: (() => void) | null = null;
    listeners = new Map<string, (message: {data: string}) => void>();
    constructor(public url: string) { FakeEventSource.instances.push(this); }
    addEventListener(name: string, listener: (message: {data: string}) => void) { this.listeners.set(name, listener); }
    close() { this.closed = true; }
    say(name: string, data: unknown) { this.listeners.get(name)?.({data: JSON.stringify(data)}); }
}

beforeEach(() => { vi.useFakeTimers(); FakeEventSource.instances = []; vi.stubGlobal("EventSource", FakeEventSource); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("the header pulse with the signals", () => {
    it("is asked on a signal only, and by its own clock again once the stream is gone", async () => {
        const unsubscribe = subscribePulse("e2", () => {});
        renderHook(() => usePulseSignal("e2", true));
        await wait(400);
        const source = FakeEventSource.instances[0]!;
        act(() => source.say("hello", {Revisions: {pulse: "p1"}}));
        getPulse.mockClear();
        for (let beat = 0; beat < 8; beat++) { await wait(15_000); act(() => source.say("heartbeat", {})); }
        expect(getPulse).not.toHaveBeenCalled();
        act(() => source.say("signal", {Name: "pulse", Rev: "p2"}));
        await wait(100);
        expect(getPulse).toHaveBeenCalledTimes(1);
        // a server without the stream answers with an error each time: the page asks as before
        act(() => source.onerror?.());
        await wait(120_000);
        expect(getPulse.mock.calls.length).toBeGreaterThan(3);
        unsubscribe();
    });
});
