// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {DemoInbox} from "./DemoInbox";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("opens an empty inbox without a number and asks the server nothing", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("ResizeObserver", class {observe() {} unobserve() {} disconnect() {}});
    render(<DemoInbox />);
    const bell = screen.getByRole("button", {name: "Вхідні"});
    expect(bell.textContent).toBe("Вхідні");
    fireEvent.click(bell);
    expect(screen.getByText("Немає сповіщень")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
});
