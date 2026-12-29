// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import {LiveStatus, shownFreshness} from "./LiveStatus";

afterEach(() => {cleanup(); vi.useRealTimers();});

const at = new Date(2026, 8, 29, 14, 5, 9).getTime();
const stream = (mode: "live" | "connecting" | "fallback", failing = false) => ({kind: "stream" as const, mode, pollSeconds: 30, failing});

describe("status wording", () => {
    it("maps every state to one wording", () => {
        expect(shownFreshness(stream("live"), at, at + 10_000)).toBe("live");
        expect(shownFreshness(stream("live"), at, at + 31_000)).toBe("reconnecting");
        expect(shownFreshness(stream("live"), 0, at)).toBe("reconnecting");
        expect(shownFreshness(stream("connecting"), at, at)).toBe("reconnecting");
        expect(shownFreshness(stream("fallback"), at, at)).toBe("polling");
        expect(shownFreshness(stream("fallback", true), at, at)).toBe("offline");
        expect(shownFreshness({kind: "polling", seconds: 30}, at, at)).toBe("polling");
        expect(shownFreshness({kind: "manual", onRefresh: () => {}, refreshing: false}, at, at)).toBe("manual");
    });
});

describe("live sign", () => {
    beforeEach(() => {vi.useFakeTimers(); vi.setSystemTime(at + 1000);});

    it("shows the time alone and says in the tooltip that the page updates itself", () => {
        render(<LiveStatus freshness={stream("live")} updatedAt={at} />);
        const sign = screen.getByRole("status");
        expect(sign.textContent).toBe("14:05");
        expect(sign.getAttribute("aria-label")).toBe("Оновлюється наживо · останнє оновлення 14:05:09");
        expect(sign.className).toBe("ib-live");
    });

    it("turns grey when the stream goes silent or polling fails", () => {
        render(<LiveStatus freshness={stream("live")} updatedAt={at} />);
        act(() => {vi.advanceTimersByTime(35_000);});
        expect(screen.getByRole("status").getAttribute("aria-label")).toBe("Немає звʼязку, оновлено 14:05:09");
        cleanup();
        render(<LiveStatus freshness={stream("fallback", true)} updatedAt={at} />);
        expect(screen.getByRole("status").className).toBe("ib-live is-off");
    });

    it("adds the page's own sentence to the tooltip", () => {
        render(<LiveStatus freshness={{kind: "polling", seconds: 30}} updatedAt={at} hint="Рейтинг заморожено о 14:00." />);
        expect(screen.getByRole("status").getAttribute("aria-label")).toContain("14:05:09. Рейтинг заморожено о 14:00.");
    });

    it("offers a refresh button and no sign when the list does not refresh itself", () => {
        const onRefresh = vi.fn();
        render(<LiveStatus freshness={{kind: "manual", onRefresh, refreshing: false}} updatedAt={at} />);
        expect(screen.queryByRole("status")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Оновити список"}));
        expect(onRefresh).toHaveBeenCalledOnce();
    });
});
