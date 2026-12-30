// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

vi.mock("next/navigation", () => ({useRouter: () => ({replace: vi.fn(), push: vi.fn()})}));
vi.mock("./ManagerShell", () => ({useManager: () => ({event: {EventID: "e", Name: "Event", PreviewPicture: ""}, canManage: true})}));
// The words of the agree button are written on the button in the page: the mock stands in for it with a field.
vi.mock("./BlockStackEditor", () => ({BlockStackEditor: ({pageSettings, confirmWords}: {pageSettings?: React.ReactNode; confirmWords?: {onChange: (value: string) => void}}) =>
    <>{pageSettings}{confirmWords && <input aria-label="слова кнопки" onChange={event => confirmWords.onChange(event.target.value)} />}</>}));
vi.mock("./validatePageBlocks", () => ({validateLanding: () => null}));
vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));
vi.mock("react-hot-toast", () => { const toast = {success: vi.fn(), error: vi.fn()}; return {default: toast, toast}; });
vi.mock("@/api/manage", async original => ({...await original() as object, createManagePage: (...args: unknown[]) => pages.create(...args), publishManagePage: () => new Promise(() => undefined), getManagePages: async () => [], getManageConfig: async () => ({ScoreboardVisibility: 1}), getManageContent: async () => ({Variables: {}}), getManageContentVariables: async () => []}));
const pages = vi.hoisted(() => ({create: vi.fn(), gate: vi.fn()}));
vi.mock("@/api/managePageGates", async original => ({...await original() as object, putPageGate: pages.gate}));
import {CustomPageEditor} from "./PageContentEditor";

afterEach(() => {cleanup(); sessionStorage.clear();});
function mount() {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><CustomPageEditor /></QueryClientProvider>);
}

describe("the agreement of a new page", () => {
    it("is chosen before the page exists and saved with it", async () => {
        mount();
        fireEvent.change(await screen.findByRole("textbox", {name: "Назва сторінки"}), {target: {value: "Правила"}});
        fireEvent.change(screen.getByRole("textbox", {name: "Адреса сторінки"}), {target: {value: "terms"}});
        fireEvent.click(screen.getByRole("switch", {name: "Обовʼязкова: треба погодитися"}));
        expect(screen.getByText("Доки учасник не погодиться, завдання закриті.")).toBeTruthy();
        expect(screen.queryByRole("radio", {name: "Завдання"})).toBeNull();
        // The words are set in the group too, and stay the ones written on the button.
        fireEvent.change(screen.getByRole("textbox", {name: "слова кнопки"}), {target: {value: " Приймаю "}});
        expect((screen.getByRole("textbox", {name: /Текст кнопки/}) as HTMLInputElement).value).toBe(" Приймаю ");
        fireEvent.click(screen.getByRole("button", {name: "По центру"}));
        pages.create.mockResolvedValue({ID: "p9", Slug: "terms", Title: "Правила", Draft: null, Document: {blocks: []}, Visibility: 1, Navigation: 1, NavigationAfter: null, PublishedAt: null});
        pages.gate.mockResolvedValue({Blocks: [], Version: 1, Confirmed: 0, Waived: 0, Total: 0});
        fireEvent.click(screen.getByRole("button", {name: "Опублікувати"}));
        await waitFor(() => expect(pages.gate).toHaveBeenCalledWith("e", "p9", ["challenge.view"], false, "Приймаю", "center", undefined));
    });
});

describe("a new page before any input", () => {
    it("shows no field errors and no unsaved changes", async () => {
        mount();
        const title = await screen.findByRole("textbox", {name: "Назва сторінки"});
        const slug = screen.getByRole("textbox", {name: "Адреса сторінки"});
        expect(title.getAttribute("aria-invalid")).not.toBe("true");
        expect(slug.getAttribute("aria-invalid")).not.toBe("true");
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.queryByText("Не збережено")).toBeNull();
        expect(screen.queryByRole("button", {name: "Скасувати"})).toBeNull();
    });

    it("shows a field error once that field is left empty, and the unsaved state after typing", async () => {
        mount();
        const title = await screen.findByRole("textbox", {name: "Назва сторінки"});
        fireEvent.blur(title);
        expect(title.getAttribute("aria-invalid")).toBe("true");
        expect(screen.getByRole("textbox", {name: "Адреса сторінки"}).getAttribute("aria-invalid")).not.toBe("true");
        fireEvent.change(title, {target: {value: "Правила"}});
        expect(screen.getByText("Не збережено")).toBeTruthy();
    });

    it("'Publish' on an incomplete page shows the missing field's error and focuses it", async () => {
        mount();
        const title = await screen.findByRole("textbox", {name: "Назва сторінки"});
        fireEvent.change(title, {target: {value: "Правила"}});
        fireEvent.click(screen.getByRole("button", {name: /Опублікувати/}));
        const slug = screen.getByRole("textbox", {name: "Адреса сторінки"});
        expect(slug.getAttribute("aria-invalid")).toBe("true");
        expect(document.activeElement).toBe(slug);
    });
});
