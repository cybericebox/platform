// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";

const vpn = vi.hoisted(() => ({value: {available: false, connected: null as boolean | null, openVpn: vi.fn()}}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => vpn.value}));

const {WaitingPage, waitingClock, startPreposition} = await import("./WaitingPage");

beforeEach(() => { vi.useFakeTimers({toFake: ["Date", "setInterval", "clearInterval"]}); vi.setSystemTime(new Date("2026-10-01T08:00:00")); vpn.value = {available: false, connected: null, openVpn: vi.fn()}; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("waiting clock and wording", () => {
    it("drops the empty hours, and in the last ten seconds shows only the number", () => {
        expect(waitingClock(235_000).text).toBe("03:55");
        expect(waitingClock(3_723_000).text).toBe("1:02:03");
        expect(waitingClock(9_400).last).toBe(true);
        expect(waitingClock(9_400).text).toBe("10");
        expect(waitingClock(10_400).last).toBe(false);
    });
    it("says «об» only before the eleventh hour", () => {
        expect([8, 11, 12, 21].map(startPreposition)).toEqual(["о", "об", "о", "о"]);
    });
    it("names the date when the start is not today", () => {
        render(<WaitingPage event={{StartTime: new Date("2026-10-03T10:00:00").toISOString(), ShowStartCountdown: true}} />);
        expect(screen.getByText(/^Початок 3 жовтня/).textContent).toBe("Початок 3 жовтня о 10:00");
    });
});

describe("WaitingPage", () => {
    it("says only when the event starts, long before it", () => {
        render(<WaitingPage event={{StartTime: new Date("2026-10-01T11:00:00").toISOString(), ShowStartCountdown: true}} />);
        expect(screen.getByText(/^Початок об/).textContent).toBe("Початок об 11:00");
        expect(screen.queryByRole("timer")).toBeNull();
    });
    it("shows only the number in the last minutes, when the organizer shows the countdown", () => {
        render(<WaitingPage event={{StartTime: new Date("2026-10-01T08:05:00").toISOString(), ShowStartCountdown: true}} />);
        expect(screen.getByRole("timer").textContent).toBe("05:00");
        expect(screen.queryByText(/Початок/)).toBeNull();
    });
    it("keeps the line when the countdown is switched off", () => {
        render(<WaitingPage event={{StartTime: new Date("2026-10-01T08:05:00").toISOString(), ShowStartCountdown: false}} />);
        expect(screen.getByText(/^Початок/).textContent).toBe("Початок о 08:05");
        expect(screen.queryByRole("timer")).toBeNull();
    });
    it("offers the VPN while it is not connected, and only then", () => {
        vpn.value = {available: true, connected: false, openVpn: vi.fn()};
        const {rerender} = render(<WaitingPage event={{StartTime: new Date("2026-10-01T11:00:00").toISOString(), ShowStartCountdown: true}} />);
        fireEvent.click(screen.getByRole("button", {name: "Відкрити VPN"}));
        expect(vpn.value.openVpn).toHaveBeenCalled();
        vpn.value = {...vpn.value, connected: true};
        rerender(<WaitingPage event={{StartTime: new Date("2026-10-01T11:00:00").toISOString(), ShowStartCountdown: true}} />);
        expect(screen.queryByRole("button", {name: "Відкрити VPN"})).toBeNull();
    });
});
