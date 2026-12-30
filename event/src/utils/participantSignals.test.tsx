// @vitest-environment jsdom
import {act, cleanup, renderHook} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {useParticipantLive, useParticipantSignals} from "./participantSignals";

vi.mock("@/utils/origins", () => ({apiOrigin: "https://api.test"}));

class FakeEventSource {
    static instances: FakeEventSource[] = [];
    onerror: (() => void) | null = null;
    listeners = new Map<string, (message: {data: string}) => void>();
    constructor(public url: string) { FakeEventSource.instances.push(this); }
    addEventListener(name: string, listener: (message: {data: string}) => void) { this.listeners.set(name, listener); }
    close() {}
    say(name: string, data: unknown) { this.listeners.get(name)?.({data: JSON.stringify(data)}); }
}

beforeEach(() => { vi.useFakeTimers(); FakeEventSource.instances = []; vi.stubGlobal("EventSource", FakeEventSource); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("the signals of a participant", () => {
    it("open one stream and read again what each one names", async () => {
        const client = new QueryClient();
        const invalidate = vi.spyOn(client, "invalidateQueries");
        const {result} = renderHook(() => { useParticipantSignals("e3", true); return useParticipantLive("e3", true); },
            {wrapper: ({children}: {children: ReactNode}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>});
        await wait(400);
        expect(FakeEventSource.instances).toHaveLength(1);
        const source = FakeEventSource.instances[0]!;
        expect(source.url).toContain("want=board,results,team");
        expect(result.current).toBe(false);
        act(() => source.say("hello", {Revisions: {board: "b1", team: "t1", results: "s1"}}));
        expect(result.current).toBe(true);
        expect(invalidate).not.toHaveBeenCalled();
        act(() => source.say("signal", {Name: "team", Rev: "t2", SpreadMs: 500, GapMs: 3000}));
        await wait(600);
        expect(invalidate).toHaveBeenCalledWith({queryKey: ["event-own-team", "e3"]});
        expect(invalidate).toHaveBeenCalledWith({queryKey: ["event-own-challenges", "e3"]});
    });
    it("leaves the pages to their clocks when the server names nothing of it", async () => {
        const client = new QueryClient();
        const {result} = renderHook(() => useParticipantLive("e4", true),
            {wrapper: ({children}: {children: ReactNode}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>});
        await wait(400);
        act(() => FakeEventSource.instances[0]!.say("hello", {Revisions: {}}));
        expect(result.current).toBe(false);
    });
});
