// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {ConfirmDialog} from "./ConfirmDialog";
import {EventSelect} from "./EventSelect";

// jsdom has no top-layer dialog.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };

afterEach(cleanup);

function setup(props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<ConfirmDialog open title="Delete the team?" description="All results will be lost." subject="Frost Byte"
        confirmLabel="Delete" busyLabel="Deleting…" tone="danger" onCancel={onCancel} onConfirm={onConfirm} {...props} />);
    return {onCancel, onConfirm};
}

describe("ConfirmDialog", () => {
    it("focuses Cancel first and makes the danger action the solid danger button", () => {
        setup();
        expect(document.activeElement?.textContent).toBe("Скасувати");
        expect(screen.getByRole("button", {name: "Delete"}).className).toContain("ib-btn--danger-solid");
        expect(screen.getByText("Frost Byte").className).toBe("event-confirm__subject");
    });

    it("uses the primary button for a non-destructive confirmation", () => {
        setup({tone: "default"});
        expect(screen.getByRole("button", {name: "Delete"}).className).toContain("ib-btn--primary");
    });

    it("confirms on the action and cancels on Esc before any parent layer sees it", () => {
        const parent = vi.fn();
        document.addEventListener("keydown", parent, true);
        const {onCancel, onConfirm} = setup();
        fireEvent.click(screen.getByRole("button", {name: "Delete"}));
        expect(onConfirm).toHaveBeenCalledOnce();
        fireEvent.keyDown(document.body, {key: "Escape"});
        expect(onCancel).toHaveBeenCalledOnce();
        expect(parent).not.toHaveBeenCalled();
        document.removeEventListener("keydown", parent, true);
    });

    it("leaves Esc to a list opened from inside it, and takes the next one", async () => {
        const onCancel = vi.fn();
        render(<ConfirmDialog open title="Move?" confirmLabel="Move" busyLabel="Moving…" onCancel={onCancel} onConfirm={vi.fn()}>
            <EventSelect ariaLabel="Target" value="a" options={[{value: "a", label: "A"}, {value: "b", label: "B"}]} onValueChange={vi.fn()} />
        </ConfirmDialog>);
        fireEvent.keyDown(screen.getByRole("button", {name: "Target"}), {key: "Enter"});
        const list = await screen.findByRole("menu");
        fireEvent.keyDown(within(list).getByRole("menuitemradio", {name: "A"}), {key: "Escape"});
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
        expect(onCancel).not.toHaveBeenCalled();
        fireEvent.keyDown(screen.getByRole("button", {name: "Target"}), {key: "Escape"});
        expect(onCancel).toHaveBeenCalledOnce();
    });

    it("stays open while busy, shows the busy mark with the running operation and an inline error", () => {
        const {onCancel} = setup({busy: true, error: "Failed"});
        const action = screen.getByRole("button", {name: "Deleting…"});
        expect(action).toHaveProperty("disabled", true);
        expect(action.querySelector("img.ib-busy-mark")).not.toBeNull();
        expect(screen.getByRole("alert").textContent).toBe("Failed");
        fireEvent.keyDown(document.body, {key: "Escape"});
        expect(onCancel).not.toHaveBeenCalled();
    });
});
