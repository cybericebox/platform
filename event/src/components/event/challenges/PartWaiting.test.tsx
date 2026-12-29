// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, render, screen} from "@testing-library/react";
import {PartWaiting} from "./PartWaiting";

afterEach(() => {cleanup(); vi.useRealTimers();});

const clock = () => document.querySelector(".event-state__clock")?.textContent ?? null;

describe("PartWaiting", () => {
    it("counts down to the start of a part and asks for the board once at zero", () => {
        vi.useFakeTimers();
        const onZero = vi.fn();
        render(<PartWaiting startsAt={new Date(Date.now() + 12_000).toISOString()} from={new Date(Date.now() - 12_000).toISOString()} countdown waiting={false} onZero={onZero} />);
        expect(clock()).toBe("00:00:12");
        act(() => {vi.advanceTimersByTime(13_000);});
        expect(onZero).toHaveBeenCalledTimes(1);
        act(() => {vi.advanceTimersByTime(5_000);});
        expect(onZero).toHaveBeenCalledTimes(1);
    });

    it("keeps the sign alone when the organizer hides the countdown", () => {
        render(<PartWaiting startsAt={new Date(Date.now() + 60_000).toISOString()} from={new Date(Date.now() - 60_000).toISOString()} countdown={false} waiting={false} onZero={() => {}} />);
        expect(clock()).toBeNull();
        expect(screen.getByRole("heading", {name: "Частина починається"})).toBeTruthy();
    });

    it("says the team is not in the part that is open", () => {
        render(<PartWaiting startsAt={null} from={null} countdown waiting onZero={() => {}} />);
        expect(screen.getByRole("heading", {name: /вашої команди/})).toBeTruthy();
    });
});
