// @vitest-environment jsdom
import {act, cleanup, renderHook} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {usePanelParts} from "@/utils/panelStream";
import {useRunStream} from "./useRunStream";
import {showingEvery} from "./exercises/taskFlagKeys";

vi.mock("@/utils/origins", () => ({apiOrigin: "https://api.test"}));
vi.mock("@/api/pulse", () => ({getPulse: async () => ({Banners: "", Inbox: null})}));

class FakeEventSource {
    static instances: FakeEventSource[] = [];
    listeners = new Map<string, (message: {data: string}) => void>();
    onerror: (() => void) | null = null;
    constructor(public url: string) { FakeEventSource.instances.push(this); }
    addEventListener(name: string, listener: (message: {data: string}) => void) { this.listeners.set(name, listener); }
    close() {}
    say(name: string, data: unknown) { this.listeners.get(name)?.({data: JSON.stringify(data)}); }
}

beforeEach(() => { vi.useFakeTimers(); FakeEventSource.instances = []; vi.stubGlobal("EventSource", FakeEventSource); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });


describe("the signals of the organisers' panel", () => {
    let event = 0;
    const open = async () => {
        event += 1;
        const id = `p${event}`;
        const client = new QueryClient();
        const invalidate = vi.spyOn(client, "invalidateQueries");
        const hook = renderHook(() => ({run: useRunStream(id, true), parts: usePanelParts(id)}),
            {wrapper: ({children}: {children: ReactNode}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>});
        await act(async () => { await vi.advanceTimersByTimeAsync(400); });
        return {id, hook, invalidate, source: FakeEventSource.instances.at(-1)!};
    };
    it("opens one stream and reads again what each signal names", async () => {
        const {id, hook, invalidate, source} = await open();
        expect(FakeEventSource.instances).toHaveLength(1);
        expect(source.url).toBe(`https://api.test/api/signals/live?site=event&event=${id}&want=activity,people,pulse,reports,run,setup,showing,stands`);
        act(() => source.say("hello", {Revisions: {run: "a", showing: "s1", reports: "r1", activity: "x1", setup: "u1"}}));
        expect(hook.result.current).toEqual({run: true, parts: {showing: true, reports: true}});
        expect(invalidate).not.toHaveBeenCalled();
        act(() => source.say("signal", {Name: "run", Rev: "b"}));
        expect(invalidate).toHaveBeenCalledWith({queryKey: ["event-management-run", id]});
        act(() => source.say("signal", {Name: "showing", Rev: "s2"}));
        expect(invalidate).toHaveBeenCalledWith({queryKey: ["event-management-module-showing", id]});
        act(() => source.say("signal", {Name: "setup", Rev: "c"}));
        expect(invalidate).toHaveBeenCalledWith({queryKey: ["event-management-content", id]});
        expect(invalidate).toHaveBeenCalledWith({queryKey: ["event-management-staff", id]});
    });
    it("leaves every part to its own clock once the stream is gone", async () => {
        const {hook, source} = await open();
        act(() => source.say("hello", {Revisions: {run: "a", showing: "s1"}}));
        act(() => source.onerror?.());
        expect(hook.result.current).toEqual({run: false, parts: {showing: false, reports: false}});
    });
});

describe("showingEvery", () => {
    const now = Date.parse("2026-07-01T10:00:00Z");
    it("asks often only while nobody sees a module, and at the moment the next one shows", () => {
        expect(showingEvery({Started: true, Finished: false, Visible: 0}, now)).toBe(30_000);
        expect(showingEvery({Started: true, Finished: false, Visible: 2}, now)).toBe(60_000);
        expect(showingEvery({Started: false, Finished: false, Visible: 0, NextShowAt: "2026-07-01T10:00:10Z"}, now)).toBe(11_000);
        expect(showingEvery({Started: true, Finished: true, Visible: 0}, now)).toBe(300_000);
        expect(showingEvery({Started: true, Finished: false, Visible: 0}, now, true)).toBe(false);
        expect(showingEvery({Started: false, Finished: false, Visible: 0, NextShowAt: "2026-07-01T10:00:10Z"}, now, true)).toBe(11_000);
    });
});
