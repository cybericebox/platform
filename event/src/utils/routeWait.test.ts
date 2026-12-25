// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {isRouteWaiting, routeShown, routeStarted, WAIT_GIVEN_UP_AFTER_MS, WAIT_SHOWN_AFTER_MS} from "./routeWait";

beforeEach(() => {vi.useFakeTimers(); routeShown("/faq");});
afterEach(() => {routeShown("/"); vi.useRealTimers();});

describe("the wait for the next page", () => {
    it("shows only when the page is slow, and goes when it arrives", () => {
        routeStarted("/challenges");
        vi.advanceTimersByTime(WAIT_SHOWN_AFTER_MS - 1);
        expect(isRouteWaiting()).toBe(false);
        vi.advanceTimersByTime(1);
        expect(isRouteWaiting()).toBe(true);
        routeShown("/challenges");
        expect(isRouteWaiting()).toBe(false);
    });

    it("says nothing about a quick page, a filter of the same page or the projector's screen", () => {
        routeStarted("/challenges");
        routeShown("/challenges");
        routeStarted("/challenges?status=open");
        routeStarted("/live");
        vi.advanceTimersByTime(WAIT_SHOWN_AFTER_MS * 10);
        expect(isRouteWaiting()).toBe(false);
    });

    it("does not stay for ever when the navigation ends where it began", () => {
        routeStarted("/challenges");
        vi.advanceTimersByTime(WAIT_GIVEN_UP_AFTER_MS);
        expect(isRouteWaiting()).toBe(false);
    });
});
