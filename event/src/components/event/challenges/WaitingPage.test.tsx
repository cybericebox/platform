// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";

const vpn = vi.hoisted(() => ({value: {available: false, connected: null as boolean | null, openVpn: vi.fn()}}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => vpn.value}));

const {WaitingPage} = await import("./WaitingPage");
const {sceneClock, startPreposition} = await import("./StateScene");

beforeEach(() => { vi.useFakeTimers({toFake: ["Date", "setInterval", "clearInterval"]}); vi.setSystemTime(new Date("2026-10-01T08:00:00")); vpn.value = {available: false, connected: null, openVpn: vi.fn()}; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const at = (time: string) => new Date(time).toISOString();
const event = (patch: object = {}) => ({PublishTime: at("2026-10-01T07:00:00"), StartTime: at("2026-10-01T11:00:00"), ShowStartCountdown: true, ...patch});
const arc = () => document.querySelector(".arc");
const caption = () => screen.getByRole("heading").textContent;
const clock = () => document.querySelector(".event-state__clock")?.textContent ?? null;

describe("wording", () => {
    it("says «об» only before the eleventh hour", () => {
        expect([8, 11, 12, 21].map(startPreposition)).toEqual(["о", "об", "о", "о"]);
    });
    it("counts in hours, and more than a day ahead names the days on their own line", () => {
        const {container} = render(<>{sceneClock(3_723_000)}|{sceneClock((4 * 86_400 + 3 * 3600 + 59 * 60) * 1000)}</>);
        expect(container.textContent).toBe("01:02:03|4 дні03:59");
        expect(container.querySelector("small")!.textContent).toBe("4 дні");
    });
});

describe("before the start", () => {
    it("with a time and the countdown on: the clock in a ring of the share that passed, the start in words under it", () => {
        render(<WaitingPage event={event()} />);
        expect(clock()).toBe("03:00:00");
        expect(arc()!.getAttribute("stroke-dasharray")).toBe("25 100");
        expect(caption()).toBe("Початок об 11:00");
        // the seconds are not read out
        expect(screen.getByText("03:00:00").getAttribute("aria-hidden")).toBe("true");
        act(() => { vi.advanceTimersByTime(1000); });
        expect(clock()).toBe("02:59:59");
    });
    it("with the countdown off: the sign, no clock and no ring, the start still in words", () => {
        render(<WaitingPage event={event({ShowStartCountdown: false})} />);
        expect(clock()).toBeNull();
        expect(arc()).toBeNull();
        expect(caption()).toBe("Початок об 11:00");
    });
    it("draws no ring of a made-up value when the beginning of the wait is unknown", () => {
        render(<WaitingPage event={event({PublishTime: undefined})} />);
        expect(clock()).toBeNull();
        expect(arc()).toBeNull();
    });
    it("names the date when the start is not today", () => {
        render(<WaitingPage event={event({StartTime: at("2026-10-03T10:00:00")})} />);
        expect(caption()).toBe("Початок 3 жовтня о 10:00");
    });
    it("takes a countdown set while the page is open in the same box", () => {
        const {rerender} = render(<WaitingPage event={event({ShowStartCountdown: false})} />);
        const box = () => Array.from(document.querySelector(".event-scene")!.children, child => child.tagName);
        const before = box();
        rerender(<WaitingPage event={event()} />);
        expect(clock()).toBe("03:00:00");
        expect(box()).toEqual(before);
    });
    it("offers the VPN while it is not connected, and only then", () => {
        vpn.value = {available: true, connected: false, openVpn: vi.fn()};
        const {rerender} = render(<WaitingPage event={event()} />);
        fireEvent.click(screen.getByRole("button", {name: "Відкрити VPN"}));
        expect(vpn.value.openVpn).toHaveBeenCalled();
        vpn.value = {...vpn.value, connected: true};
        rerender(<WaitingPage event={event()} />);
        expect(screen.queryByRole("button", {name: "Відкрити VPN"})).toBeNull();
    });
});
