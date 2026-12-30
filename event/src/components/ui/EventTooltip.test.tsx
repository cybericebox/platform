// @vitest-environment jsdom
import {afterEach, describe, expect, it} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {EventTooltip} from "./EventTooltip";

// The behaviour of the bubble is tested with the shared tooltip (admin); here, how an event page asks for it.
afterEach(cleanup);

const bubble = () => document.querySelector<HTMLElement>(".ib-tooltip");
const button = () => screen.getByRole("button");

describe("EventTooltip", () => {
    it("describes its trigger through the bubble id", () => {
        render(<EventTooltip content="Пояснення">{id => <button type="button" aria-describedby={id}>Дія</button>}</EventTooltip>);
        expect(screen.getByRole("button", {name: "Дія", description: "Пояснення"})).toBeTruthy();
    });

    it("is never drawn inside the container of its trigger, and goes into the dialog the trigger is in", () => {
        const {container} = render(<EventTooltip content="Пояснення">{() => <button type="button">Дія</button>}</EventTooltip>);
        fireEvent.focus(button());
        expect(bubble()!.parentElement!.parentElement).toBe(document.body);
        expect(container.contains(bubble())).toBe(false);
        cleanup();
        render(<dialog open><div className="scrolls"><EventTooltip content="Пояснення">{() => <button type="button">Дія</button>}</EventTooltip></div></dialog>);
        fireEvent.focus(button());
        expect(bubble()!.parentElement).toBe(document.querySelector("dialog"));
    });

    it("keeps a silent bubble out of the accessibility tree", () => {
        render(<EventTooltip content="Перемістити" silent>{() => <button type="button" aria-label="Перемістити рядок" />}</EventTooltip>);
        fireEvent.focus(button());
        expect(bubble()!.textContent).toBe("Перемістити");
        expect(button().getAttribute("aria-describedby")).toBeNull();
    });

    it("shows a truncated hint only when the text overflows", () => {
        render(<EventTooltip content="Повний текст" truncated>{() => <button type="button">Повний текст</button>}</EventTooltip>);
        fireEvent.focus(button());
        expect(bubble()).toBeNull();
        Object.defineProperty(button(), "scrollWidth", {configurable: true, value: 200});
        Object.defineProperty(button(), "clientWidth", {configurable: true, value: 100});
        fireEvent.blur(button());
        fireEvent.focus(button());
        expect(bubble()!.textContent).toBe("Повний текст");
    });

    it("toggles a help bubble on a click and reads lines with bullets as a list", () => {
        render(<EventTooltip content={"Бали:\\n• за розв'язок"} help>{id => <button type="button" aria-label="Про бали" aria-describedby={id}>?</button>}</EventTooltip>);
        fireEvent.click(button());
        expect(button().getAttribute("aria-expanded")).toBe("true");
        expect(bubble()!.style.visibility).toBe("visible");
        expect(bubble()!.querySelector(".ib-tip__point")!.textContent).toBe("за розв'язок");
        fireEvent.click(button());
        expect(button().getAttribute("aria-expanded")).toBe("false");
    });
});
