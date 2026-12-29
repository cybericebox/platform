// @vitest-environment jsdom
import {cleanup, renderHook} from "@testing-library/react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {useAnalyticsFreshness} from "./useAnalyticsFreshness";

const event = {FinishTime: null as string | null};
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event})}));

beforeEach(() => vi.useFakeTimers({now: Date.parse("2026-07-01T10:00:00Z")}));
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("useAnalyticsFreshness", () => {
    it.each([[null], ["2026-07-02T10:00:00Z"]])("asks on the period while the event is not over (finish %s)", finish => {
        event.FinishTime = finish;
        const {result} = renderHook(() => useAnalyticsFreshness(15));
        expect(result.current.over).toBe(false);
        expect(result.current.read).toEqual({refetchInterval: 15_000, refetchOnWindowFocus: false});
    });
    it("reads a finished event on opening and on return only", () => {
        event.FinishTime = "2026-06-30T10:00:00Z";
        const {result} = renderHook(() => useAnalyticsFreshness(15));
        expect(result.current.over).toBe(true);
        expect(result.current.read).toEqual({refetchInterval: false, refetchOnMount: "always", refetchOnWindowFocus: "always"});
    });
});
