// @vitest-environment jsdom
import {afterEach, expect, it} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {PanelGroup} from "./SidePanel";

afterEach(() => {cleanup(); localStorage.clear();});

const group = (error: boolean) => <PanelGroup id="t" title="Група" aside={<input type="checkbox" aria-label="увімкнено" />}><input aria-label="поле" aria-invalid={error} /></PanelGroup>;

it("folds by its name, remembers it, keeps the switch and opens itself on an error", () => {
    render(group(false));
    fireEvent.click(screen.getByRole("button", {name: "Група"}));
    expect(screen.queryByRole("textbox", {name: "поле"})).toBeNull();
    expect(screen.getByRole("checkbox", {name: "увімкнено"})).toBeTruthy();
    cleanup();
    render(group(false));
    expect(screen.getByRole("button", {name: "Група"}).getAttribute("aria-expanded")).toBe("false");
    cleanup();
    const again = render(group(false));
    again.rerender(group(true));
    expect(screen.getByRole("textbox", {name: "поле"})).toBeTruthy();
});
