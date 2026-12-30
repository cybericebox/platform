// @vitest-environment jsdom
import {act, cleanup, renderHook} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {useLiveSchedule} from "./useLiveSchedule";
import {closedBoardPollMs, boardPollMs} from "./challenges/boardPoll";

const event = {EventID: "e1", StartTime: "2026-07-01T09:00:00Z", FinishTime: "2026-07-02T09:00:00Z", Status: 2} as PublicEventInfo;
const getClientEventInfo = vi.fn(async () => event);
vi.mock("@/api/clientEventInfo", () => ({getClientEventInfo: () => getClientEventInfo()}));
vi.mock("@/utils/origins", () => ({apiOrigin: "https://api.test"}));
vi.mock("next/navigation", () => ({useRouter: () => router}));
const router = {refresh: vi.fn()};

class FakeEventSource {
    static instances: FakeEventSource[] = [];
    listeners = new Map<string, (message: {data: string}) => void>();
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(public url: string) { FakeEventSource.instances.push(this); }
    addEventListener(name: string, listener: (message: {data: string}) => void) { this.listeners.set(name, listener); }
    close() {}
    say(name: string, data: unknown) { this.listeners.get(name)?.({data: JSON.stringify(data)}); }
}

beforeEach(() => { vi.useFakeTimers({now: Date.parse("2026-07-01T10:00:00Z")}); FakeEventSource.instances = []; getClientEventInfo.mockClear(); vi.stubGlobal("EventSource", FakeEventSource); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function mount(streamed: boolean) {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    renderHook(() => useLiveSchedule(event, true, streamed), {wrapper: ({children}: {children: ReactNode}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>});
    return invalidate;
}
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("useLiveSchedule with the stream of the run", () => {
    it("asks on a period without it", async () => {
        mount(false);
        await wait(80_000);
        expect(FakeEventSource.instances).toHaveLength(0);
        expect(getClientEventInfo.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    it("asks rarely while it is open, and at once when the run changes", async () => {
        const invalidate = mount(true);
        await wait(400);
        const source = FakeEventSource.instances[0]!;
        expect(source.url).toBe("https://api.test/api/signals/live?site=event&event=e1&want=run");
        act(() => source.say("hello", {Revisions: {run: "a"}}));
        // the stream proves itself alive, or it would be opened again
        for (let beat = 0; beat < 8; beat++) { await wait(15_000); act(() => source.say("heartbeat", {})); }
        expect(getClientEventInfo).not.toHaveBeenCalled();
        act(() => source.say("signal", {Name: "run", Rev: "b", SpreadMs: 0, GapMs: 0}));
        await wait(4_000);
        expect(getClientEventInfo).toHaveBeenCalledTimes(1);
        expect(invalidate).toHaveBeenCalledWith({queryKey: ["event-own-challenges", "e1"]});
    });
});

describe("the board is asked less where nothing can change", () => {
    it("far from the start the schedule tells when it comes", () => {
        expect(closedBoardPollMs(3_600_000)).toBe(60_000);
        expect(closedBoardPollMs(20_000)).toBe(10_000);
        expect(closedBoardPollMs(-5_000)).toBe(10_000);
    });
    it("after the finish the tasks on screen are read seldom", () => {
        expect(boardPollMs({Challenges: [{}]} as never, 0, true)).toBe(60_000);
        expect(boardPollMs({Challenges: [{}]} as never, 0, false)).toBe(30_000);
    });
});
