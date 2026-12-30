// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {act, cleanup, render, screen} from "@testing-library/react";
import {BreakScene} from "./StateScene";

beforeEach(() => { vi.useFakeTimers({toFake: ["Date", "setInterval", "clearInterval"]}); vi.setSystemTime(new Date("2026-10-01T14:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const at = (time: string) => new Date(time).toISOString();
const from = at("2026-10-01T13:00:00");
const until = at("2026-10-01T15:00:00");
const clock = () => document.querySelector(".event-state__clock")?.textContent ?? null;
const arc = () => document.querySelector(".arc");

it("with a time and the countdown on: clock, ring and the time in words", () => {
    render(<BreakScene from={from} until={until} countdown />);
    expect(screen.getByRole("heading", {name: "Перерва"})).toBeTruthy();
    expect(screen.getByText("Далі о 15:00")).toBeTruthy();
    expect(clock()).toBe("01:00:00");
    expect(arc()!.getAttribute("stroke-dasharray")).toBe("50 100");
});

it("with the countdown off: the sign and the time in words", () => {
    render(<BreakScene from={from} until={until} countdown={false} />);
    expect(screen.getByText("Далі о 15:00")).toBeTruthy();
    expect(clock()).toBeNull();
    expect(arc()).toBeNull();
});

it("with no time: the name alone, and the time appears when it is set", () => {
    const {rerender} = render(<BreakScene from={from} until={null} countdown />);
    expect(screen.queryByText(/Далі/)).toBeNull();
    expect(clock()).toBeNull();
    rerender(<BreakScene from={from} until={until} countdown />);
    expect(screen.getByText("Далі о 15:00")).toBeTruthy();
    expect(clock()).toBe("01:00:00");
});

it("asks for the tasks once when the break ends", () => {
    const zero = vi.fn();
    render(<BreakScene from={from} until={at("2026-10-01T14:00:02")} countdown={false} onZero={zero} />);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(zero).toHaveBeenCalledTimes(1);
});
