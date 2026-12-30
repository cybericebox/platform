// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

vi.mock("next/navigation", () => ({usePathname: () => "/manage/forms", useRouter: () => ({replace: vi.fn()}), useSearchParams: () => new URLSearchParams()}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1"}, canManage: true})}));
const create = vi.hoisted(() => vi.fn());
const server = vi.hoisted(() => ({forms: [] as unknown[], remove: vi.fn()}));
vi.mock("@/api/manageFormResponses", async original => ({...(await original() as object), getManageGenericForms: async () => server.forms, createManageGenericForm: create, deleteManageGenericForm: server.remove}));

import Page from "./page";

afterEach(() => {cleanup(); window.sessionStorage.clear(); create.mockReset(); server.forms = []; server.remove.mockReset();});

const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><Page /></QueryClientProvider>);
// With no form yet the page is its empty state; the editor comes with the first press.
const start = async () => {mount(); fireEvent.click(await screen.findByRole("button", {name: "Створити форму"}));};
const titleError = "Додайте назву форми.";

describe("a new form", () => {
    it("shows the picture of an empty section instead of an empty editor", async () => {
        mount();
        expect(await screen.findByText("Ще немає форм")).toBeTruthy();
        expect(screen.queryByRole("textbox")).toBeNull();
    });
    it("shows no error before the person touched anything, and calls itself a form", async () => {
        await start();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.getByRole("heading", {name: /Нова форма/})).toBeTruthy();
        expect(screen.queryByText(/опитуван/i)).toBeNull();
    });
    it("names the missing title when the field is left, and nothing else", async () => {
        await start();
        fireEvent.blur(await screen.findByRole("textbox", {name: /Назва/}));
        expect(screen.getByText(titleError)).toBeTruthy();
        expect(screen.getAllByRole("alert")).toHaveLength(1);
    });
    it("shows what is missing when save is pressed, and sends nothing", async () => {
        await start();
        fireEvent.click(screen.getByRole("button", {name: "Створити форму"}));
        expect(screen.getByText(titleError)).toBeTruthy();
        // The one question it starts with has no words yet.
        expect(screen.getAllByRole("alert").length).toBeGreaterThan(1);
        expect(create).not.toHaveBeenCalled();
    });
    it("keeps a new question quiet until it is left or save is pressed", async () => {
        await start();
        fireEvent.keyDown(await screen.findByRole("button", {name: "Додати блок"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Питання"}));
        expect(screen.queryByRole("alert")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Створити форму"}));
        expect(screen.getAllByRole("alert").length).toBeGreaterThan(1);
    });
});

describe("deleting a form", () => {
    beforeAll(() => {
        HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {this.setAttribute("open", "");};
        HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {this.removeAttribute("open");};
    });
    const listed = (HasAnswers?: boolean) => ({ID: "11111111-0000-4000-8000-000000000001", Title: "Тест", Enabled: true, Required: false, Document: {blocks: []}, UpdatedAt: "2026-12-28T10:00:00Z", HasAnswers});
    const openMenu = async () => {
        const trigger = await screen.findByRole("button", {name: "Дії з формою «Тест»"});
        fireEvent.keyDown(trigger, {key: "Enter"});
        return screen.findByRole("menuitem", {name: "Видалити"});
    };

    it("asks first, then removes the form from the table", async () => {
        server.forms = [listed(false)];
        server.remove.mockResolvedValue(undefined);
        mount();
        fireEvent.click(await openMenu());
        expect(server.remove).not.toHaveBeenCalled();
        fireEvent.click(within(await screen.findByRole("alertdialog", {name: "Видалити форму?"})).getByRole("button", {name: "Видалити"}));
        expect(await screen.findByText("Ще немає форм")).toBeTruthy();
        expect(server.remove).toHaveBeenCalledWith("e1", listed().ID);
    });

    it("keeps the item grey and says why once somebody has answered", async () => {
        server.forms = [listed(true)];
        mount();
        const item = await openMenu();
        expect(item.getAttribute("aria-disabled")).toBe("true");
        expect(document.getElementById(item.getAttribute("aria-describedby")!)?.textContent).toBe("Є відповіді: форму можна лише вимкнути");
        fireEvent.click(item);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("offers nothing on a server that cannot delete forms", async () => {
        server.forms = [listed()];
        mount();
        await screen.findByRole("button", {name: "Тест"});
        expect(screen.queryByRole("button", {name: "Дії з формою «Тест»"})).toBeNull();
    });
});

it("gives up the named errors together with the changes", async () => {
    await start();
    fireEvent.click(screen.getAllByRole("switch")[0]);
    fireEvent.click(screen.getByRole("button", {name: "Створити форму"}));
    expect(screen.getByText(titleError)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name: "Скасувати"}));
    expect(screen.queryByText(titleError)).toBeNull();
});
