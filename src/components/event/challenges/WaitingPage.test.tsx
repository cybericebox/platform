// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";

const vpn = vi.hoisted(() => ({value: {available: false, connected: null as boolean | null, openVpn: vi.fn()}}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => vpn.value}));

const {WaitingPage} = await import("./WaitingPage");

beforeEach(() => { vi.useFakeTimers({toFake: ["Date", "setInterval", "clearInterval"]}); vi.setSystemTime(new Date("2026-10-01T08:00:00")); vpn.value = {available: false, connected: null, openVpn: vi.fn()}; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("WaitingPage", () => {
    it("says only when the event starts, long before it", () => {
        render(<WaitingPage event={{StartTime: new Date("2026-10-01T11:00:00").toISOString(), ShowStartCountdown: true}} />);
        expect(screen.getByText("Початок 11:00")).toBeTruthy();
        expect(screen.queryByRole("timer")).toBeNull();
    });
    it("shows only the number in the last minutes, when the organizer shows the countdown", () => {
        render(<WaitingPage event={{StartTime: new Date("2026-10-01T08:05:00").toISOString(), ShowStartCountdown: true}} />);
        expect(screen.getByRole("timer")).toBeTruthy();
        expect(screen.queryByText(/Початок/)).toBeNull();
    });
    it("keeps the line when the countdown is switched off", () => {
        render(<WaitingPage event={{StartTime: new Date("2026-10-01T08:05:00").toISOString(), ShowStartCountdown: false}} />);
        expect(screen.getByText("Початок 08:05")).toBeTruthy();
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
