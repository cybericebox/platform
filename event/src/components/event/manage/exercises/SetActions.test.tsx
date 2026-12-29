// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import type {EventExerciseAttachment} from "@/api/manageChallenges";
import {SetActions} from "./SetActions";

afterEach(cleanup);

const attachment = {ID: "a", UpdateAvailable: true} as EventExerciseAttachment;
const open = () => fireEvent.keyDown(screen.getByRole("button", {name: "Дії з модулем Test"}), {key: "Enter"});
const names = () => screen.getAllByRole("menuitem").map(item => item.textContent);

describe("SetActions", () => {
    it("lists the actions of a catalog set by name, removing last", () => {
        const onAction = vi.fn();
        render(<SetActions attachment={attachment} kind="catalog" name="Test" editURL={null} busy={false} onAction={onAction} />);
        open();
        expect(names()).toEqual(["Створити копію для заходу", "Оновити до нової версії", "Прибрати із заходу"]);
        const remove = screen.getByRole("menuitem", {name: "Прибрати із заходу"});
        expect(remove.className).toContain("is-danger");
        fireEvent.click(remove);
        expect(onAction.mock.calls).toEqual([["detach"]]);
    });

    it("offers edit and the catalog version for an event copy", () => {
        render(<SetActions attachment={{...attachment, UpdateAvailable: false}} kind="fork" name="Test" editURL="https://x/detail" busy={false} onAction={vi.fn()} />);
        open();
        expect(names()).toEqual(["Редагувати модуль", "Повернути версію з каталогу", "Прибрати із заходу"]);
        expect(screen.getByRole("menuitem", {name: "Редагувати модуль"}).getAttribute("href")).toBe("https://x/detail");
    });

    it("keeps the copy off and says why under it", () => {
        const onAction = vi.fn();
        render(<SetActions attachment={attachment} kind="catalog" name="Test" editURL={null} busy={false} broken onAction={onAction} />);
        open();
        const fork = screen.getByRole("menuitem", {name: /Створити копію для заходу/});
        expect(fork.getAttribute("aria-disabled")).toBe("true");
        expect(fork.textContent).toContain("Копія не допоможе");
        fireEvent.click(fork);
        expect(onAction).not.toHaveBeenCalled();
    });
});
