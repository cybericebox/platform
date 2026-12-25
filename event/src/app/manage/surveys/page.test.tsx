// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

vi.mock("next/navigation", () => ({usePathname: () => "/manage/surveys", useRouter: () => ({replace: vi.fn()}), useSearchParams: () => new URLSearchParams()}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1"}, canManage: true})}));
const create = vi.hoisted(() => vi.fn());
vi.mock("@/api/manageFormResponses", async original => ({...(await original() as object), getManageGenericForms: async () => [], createManageGenericForm: create}));

import Page from "./page";

afterEach(() => {cleanup(); window.sessionStorage.clear(); create.mockReset();});

const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><Page /></QueryClientProvider>);
const titleError = "Додайте назву форми.";
const questionError = "Додайте хоча б одне питання.";

describe("a new form", () => {
    it("shows no error before the person touched anything, and calls itself a form", async () => {
        mount();
        expect(await screen.findByRole("button", {name: "Створити форму"})).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.getByText("Нова форма")).toBeTruthy();
        expect(screen.queryByText(/опитуван/i)).toBeNull();
    });
    it("names the missing title when the field is left, and nothing else", async () => {
        mount();
        fireEvent.blur(await screen.findByRole("textbox", {name: /Назва/}));
        expect(screen.getByText(titleError)).toBeTruthy();
        expect(screen.queryByText(questionError)).toBeNull();
    });
    it("shows what is missing when save is pressed, and sends nothing", async () => {
        mount();
        fireEvent.click(await screen.findByRole("button", {name: "Створити форму"}));
        expect(screen.getByText(titleError)).toBeTruthy();
        expect(screen.getByText(questionError)).toBeTruthy();
        expect(create).not.toHaveBeenCalled();
    });
    it("keeps a new question quiet until it is left or save is pressed", async () => {
        mount();
        fireEvent.click(await screen.findByRole("button", {name: "Питання"}));
        expect(screen.queryByRole("alert")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Створити форму"}));
        expect(screen.getAllByRole("alert").length).toBeGreaterThan(1);
    });
});
