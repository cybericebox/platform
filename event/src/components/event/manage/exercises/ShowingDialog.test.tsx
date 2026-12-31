// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {ShowingDialog} from "./ShowingDialog";
import {SHOWING, type Showing} from "./showingModel";

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {this.setAttribute("open", "");};
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {this.removeAttribute("open");};
});
afterEach(cleanup);

const atStart: Showing = {OpenMode: SHOWING.atStart, OpenAt: null, OpenAfterSeconds: null, CloseAt: null, CloseAfterSeconds: null};
const open = (initial = atStart, onSave = vi.fn()) => {
    render(<ShowingDialog initial={initial} subject="Web" inPart={false} busy={false} onCancel={vi.fn()} onSave={onSave} />);
    return onSave;
};
const save = () => screen.getByRole("button", {name: "Зберегти"}) as HTMLButtonElement;

describe("when a module shows", () => {
    it("keeps each field in the line of its choice, filled and working only while the choice is ticked", () => {
        const onSave = open();
        const field = screen.getByRole("spinbutton", {name: "Хвилин після старту"}) as HTMLInputElement;
        expect(field.value).toBe("30");
        expect(field.disabled).toBe(true);
        expect((screen.getByRole("spinbutton", {name: "Хвилин після показу"}) as HTMLInputElement).value).toBe("60");
        fireEvent.click(screen.getByRole("radio", {name: "Через кілька хвилин після старту"}));
        expect(field.disabled).toBe(false);
        fireEvent.change(field, {target: {value: "0"}});
        expect(field.getAttribute("aria-invalid")).toBe("true");
        expect(screen.getByRole("alert").textContent).toBe("Від 1 до 527040 хв");
        expect(save().disabled).toBe(true);
        fireEvent.change(field, {target: {value: "30"}});
        fireEvent.click(screen.getByRole("radio", {name: "Через кілька хвилин після показу"}));
        fireEvent.click(save());
        expect(onSave).toHaveBeenCalledWith({OpenMode: SHOWING.afterStart, OpenAt: null, OpenAfterSeconds: 1800, CloseAt: null, CloseAfterSeconds: 3600});
    });

    it("ticks nothing while nothing was decided and asks to choose on saving", () => {
        const onSave = open({...atStart, OpenMode: SHOWING.notChosen});
        const group = screen.getByRole("group", {name: "Показати"});
        expect([...group.querySelectorAll<HTMLInputElement>("input[type=radio]")].some(input => input.checked)).toBe(false);
        expect(screen.queryByRole("radio", {name: /Не вибрано|Не налаштовано/})).toBeNull();
        expect((screen.getByRole("group", {name: "Сховати"}) as HTMLFieldSetElement).disabled).toBe(true);
        fireEvent.click(save());
        expect(onSave).not.toHaveBeenCalled();
        expect(screen.getByRole("alert").textContent).toBe("Виберіть, коли показувати.");
    });

    it("says at the field what falls outside the event or hides before showing", () => {
        const window = {start: "2027-01-07T09:00:00Z", end: "2027-01-07T11:00:00Z"};
        const onSave = vi.fn();
        render(<ShowingDialog initial={atStart} subject="Web" inPart={false} window={window} busy={false} onCancel={vi.fn()} onSave={onSave} />);
        fireEvent.click(screen.getByRole("radio", {name: "Через кілька хвилин після старту"}));
        fireEvent.change(screen.getByRole("spinbutton", {name: "Хвилин після старту"}), {target: {value: "600"}});
        expect(screen.getByRole("alert").textContent).toMatch(/^Поза часом заходу/);
        fireEvent.change(screen.getByRole("spinbutton", {name: "Хвилин після старту"}), {target: {value: "30"}});
        cleanup();
        render(<ShowingDialog initial={{...atStart, OpenMode: SHOWING.atTime, OpenAt: "2027-01-07T10:00:00Z", CloseAt: "2027-01-07T09:30:00Z"}} subject="Web" inPart={false} window={window} busy={false} onCancel={vi.fn()} onSave={onSave} />);
        expect(screen.getByRole("alert").textContent).toBe("Сховати можна лише після показу.");
        expect(save().disabled).toBe(true);
    });
});
