// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";

vi.mock("@/utils/theme", () => ({readThemeChoice: () => "light", setThemeChoice: vi.fn(), watchSystemTheme: () => () => {}}));
const {ThemeToggle} = await import("./ThemeToggle");
const {setThemeChoice} = await import("@/utils/theme");

// A frame runs at once, but not the loop of an open tooltip that follows its trigger (it would never end).
beforeEach(() => { vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { if (cb.name !== "follow") cb(0); return 0; }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("is one tab stop: only the checked radio is tabbable, and it carries no duplicate description", () => {
    render(<ThemeToggle />);
    const radios = screen.getAllByRole("radio");
    expect(radios.map(radio => radio.tabIndex)).toEqual([0, -1, -1]);
    expect(radios.every(radio => !radio.hasAttribute("aria-describedby"))).toBe(true);
});

it("moves and selects with the arrow keys", () => {
    render(<ThemeToggle />);
    fireEvent.keyDown(screen.getByRole("radio", {name: "Світла"}), {key: "ArrowRight"});
    expect(setThemeChoice).toHaveBeenCalledWith("dark");
    expect(screen.getByRole("radio", {name: "Темна"}).getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("radio", {name: "Темна"}));
});

