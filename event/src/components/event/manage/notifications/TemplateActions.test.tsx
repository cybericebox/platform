// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {TemplateActions} from "./TemplateActions";
import type {TemplateMode} from "./notificationModel";

afterEach(cleanup);

// jsdom has no <dialog> behaviour.
beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {this.setAttribute("open", "");};
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {this.removeAttribute("open");};
});

function setup(mode: TemplateMode, onReset = vi.fn().mockResolvedValue(true)) {
    const handlers = {onCustomize: vi.fn(), onEdit: vi.fn(), onRestore: vi.fn(), onReset, onDeleteDraft: vi.fn().mockResolvedValue(true)};
    render(<TemplateActions mode={mode} canManage busy={false} {...handlers} />);
    return handlers;
}

const choose = async (name: RegExp) => {fireEvent.keyDown(screen.getByRole("button", {name: "Інші дії"}), {key: "ArrowDown"}); fireEvent.click(await screen.findByRole("menuitem", {name}));};

describe("TemplateActions", () => {
    it("keeps the confirmation open and shows a failed reset inside it", async () => {
        setup("edit", vi.fn().mockResolvedValue("Не вдалося відновити шаблон."));
        await choose(/Відновити шаблон за замовчуванням/);
        fireEvent.click(screen.getAllByRole("button", {name: "Відновити шаблон за замовчуванням", hidden: true}).at(-1)!);
        const dialog = screen.getByRole("alertdialog", {name: "Відновити шаблон за замовчуванням?", hidden: true});
        await waitFor(() => expect(dialog.textContent).toContain("Не вдалося відновити шаблон."));
        expect(dialog.hasAttribute("open")).toBe(true);
    });

    it("deletes the open draft only after the confirmation", async () => {
        const handlers = setup("edit");
        await choose(/Видалити чернетку/);
        expect(handlers.onDeleteDraft).not.toHaveBeenCalled();
        fireEvent.click(screen.getAllByRole("button", {name: "Видалити", hidden: true}).at(-1)!);
        await waitFor(() => expect(handlers.onDeleteDraft).toHaveBeenCalled());
    });

    it("has no draft deletion on a published copy", () => {
        setup("view");
        fireEvent.keyDown(screen.getByRole("button", {name: "Інші дії"}), {key: "ArrowDown"});
        expect(screen.queryByRole("menuitem", {name: /Видалити чернетку/})).toBeNull();
    });

    it("offers only 'Customize for this event' on the platform template", () => {
        const handlers = setup("platform");
        expect(screen.queryByRole("button", {name: "Інші дії"})).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Налаштувати для заходу"}));
        expect(handlers.onCustomize).toHaveBeenCalled();
    });

    it("edits a published copy through a draft", () => {
        const handlers = setup("view");
        fireEvent.click(screen.getByRole("button", {name: /Редагувати/}));
        expect(handlers.onEdit).toHaveBeenCalled();
    });

    it("restores an older version as a draft", () => {
        const handlers = setup("previous");
        fireEvent.click(screen.getByRole("button", {name: "Відновити як чернетку"}));
        expect(handlers.onRestore).toHaveBeenCalled();
    });

    it("shows nothing without a template", () => {
        setup("none");
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("returns to the standard template only after a confirmation", async () => {
        const handlers = setup("edit");
        await choose(/Відновити шаблон за замовчуванням/);
        expect(handlers.onReset).not.toHaveBeenCalled();
        const dialog = screen.getByRole("alertdialog", {name: "Відновити шаблон за замовчуванням?", hidden: true});
        expect(dialog.textContent).toContain("Відновити шаблон за замовчуванням?");
        fireEvent.click(screen.getAllByRole("button", {name: "Відновити шаблон за замовчуванням", hidden: true}).at(-1)!);
        await waitFor(() => expect(handlers.onReset).toHaveBeenCalledTimes(1));
    });

    it("keeps the template when the confirmation is cancelled", async () => {
        const handlers = setup("edit");
        await choose(/Відновити шаблон за замовчуванням/);
        fireEvent.click(screen.getByRole("button", {name: "Скасувати", hidden: true}));
        expect(handlers.onReset).not.toHaveBeenCalled();
    });
});
