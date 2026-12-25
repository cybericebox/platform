// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, render, screen} from "@testing-library/react";
import {PartWaiting} from "./PartWaiting";

afterEach(() => {cleanup(); vi.useRealTimers();});

describe("PartWaiting", () => {
    it("counts down to the start of a part and asks for the board once at zero", () => {
        vi.useFakeTimers();
        const onZero = vi.fn();
        render(<PartWaiting startsAt={new Date(Date.now() + 12_000).toISOString()} waiting={false} onZero={onZero} />);
        expect(screen.getByRole("timer").textContent).toBe("00:12");
        act(() => {vi.advanceTimersByTime(13_000);});
        expect(onZero).toHaveBeenCalledTimes(1);
        act(() => {vi.advanceTimersByTime(5_000);});
        expect(onZero).toHaveBeenCalledTimes(1);
    });

    it("says the team is not in the part that is open", () => {
        render(<PartWaiting startsAt={null} waiting onZero={() => {}} />);
        expect(screen.getByText(/вашої команди/)).toBeTruthy();
    });
});
