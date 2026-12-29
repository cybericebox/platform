// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import type {LiveScreenSummary} from "@/api/manageLive";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {LiveScreenMenuItems} from "./LiveScreenMenuItems";
import {useLiveScreenActions} from "./useLiveScreenActions";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };

const api = vi.hoisted(() => ({create: vi.fn(), rename: vi.fn(), duplicate: vi.fn(), remove: vi.fn()}));
vi.mock("@/api/manageLive", async importOriginal => ({...await importOriginal<typeof import("@/api/manageLive")>(),
    createLiveScreen: api.create, renameLiveScreen: api.rename, duplicateLiveScreen: api.duplicate, deleteLiveScreen: api.remove}));

const summary = (ID: string, Name: string): LiveScreenSummary => ({ID, Name, Position: 0, Version: 1, Format: "rating", Standard: false, Published: true, ShownToParticipants: false, HasDraft: false, UpdatedAt: "2026-10-22T10:00:00Z", Link: null});
const two = [summary("a", "Екран 1"), summary("b", "Бокові")];

afterEach(cleanup);
beforeEach(() => Object.values(api).forEach(fn => fn.mockReset()));

// The actions live behind «⋯»: open it, then pick the item.
async function action(name: RegExp | string) {
    fireEvent.pointerDown(screen.getByRole("button", {name: "Дії з екраном"}), {button: 0, ctrlKey: false});
    return await screen.findByRole("menuitem", {name});
}

function Menu({screens, max, onChanged}: {screens: LiveScreenSummary[]; max: number; onChanged: (select?: string) => void}) {
    const actions = useLiveScreenActions({eventID: "e", screens, onChanged});
    return <>
        <DropdownMenu.Root>
            <DropdownMenu.Trigger aria-label="Дії з екраном">⋯</DropdownMenu.Trigger>
            <DropdownMenu.Content><LiveScreenMenuItems screens={screens} max={max} currentID="a" actions={actions} /></DropdownMenu.Content>
        </DropdownMenu.Root>
        {actions.error && <small role="alert">{actions.error}</small>}
        {actions.dialogs}
    </>;
}

function mount(screens = two, onChanged = vi.fn()) {
    render(<Menu screens={screens} max={10} onChanged={onChanged} />);
    return onChanged;
}

describe("the screen actions in the editor menu", () => {
    it("creates a screen and opens it", async () => {
        api.create.mockResolvedValue(summary("c", "Екран 2"));
        const onChanged = mount();
        fireEvent.click(await action(/Новий екран/));
        await waitFor(() => expect(onChanged).toHaveBeenCalledWith("c"));
        expect(api.create).toHaveBeenCalledWith("e");
    });

    it("stops at the maximum and never deletes the only screen", async () => {
        mount([summary("a", "Екран 1")]);
        await action(/Новий екран/);
        expect(screen.queryByRole("menuitem", {name: /Видалити екран/})).toBeNull();
        cleanup();
        render(<Menu screens={two} max={2} onChanged={vi.fn()} />);
        expect((await action(/Новий екран/)).getAttribute("aria-disabled")).toBe("true");
        expect(screen.getByText("Більше екранів додати не можна: максимум — 2.")).toBeTruthy();
    });

    it("renames with the error beside the empty name", async () => {
        api.rename.mockResolvedValue(summary("a", "Головний"));
        const onChanged = mount();
        fireEvent.click(await action(/Перейменувати екран/));
        const input = screen.getByLabelText("Назва екрана");
        fireEvent.change(input, {target: {value: "  "}});
        expect(input.getAttribute("aria-invalid")).toBe("true");
        expect(screen.getByText("Вкажіть назву екрана")).toBeTruthy();
        fireEvent.change(input, {target: {value: " Головний "}});
        fireEvent.click(screen.getByRole("button", {name: /Зберегти/}));
        await waitFor(() => expect(api.rename).toHaveBeenCalledWith("e", "a", "Головний"));
        await waitFor(() => expect(onChanged).toHaveBeenCalled());
    });

    it("deletes after the confirmation and opens the remaining screen", async () => {
        api.remove.mockResolvedValue(undefined);
        const onChanged = mount();
        fireEvent.click(await action(/Видалити екран/));
        fireEvent.click(screen.getByRole("button", {name: /^Видалити$/}));
        await waitFor(() => expect(onChanged).toHaveBeenCalledWith("b"));
        expect(api.remove).toHaveBeenCalledWith("e", "a");
    });

    it("names the page that shows the screen when deleting it is refused", async () => {
        api.remove.mockRejectedValue(Object.assign(new Error("refused"), {status: 409, code: 71165, context: {page: "Фінальні результати"}}));
        const onChanged = mount();
        fireEvent.click(await action(/Видалити екран/));
        fireEvent.click(await screen.findByRole("button", {name: /^Видалити/}));
        await waitFor(() => expect(screen.getByText("Екран стоїть на сторінці «Фінальні результати».")).toBeTruthy());
        expect(onChanged).not.toHaveBeenCalled();
    });
});
