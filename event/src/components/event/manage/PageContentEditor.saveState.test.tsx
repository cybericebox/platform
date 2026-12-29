// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError, type ManagePage} from "@/api/manage";
import {ApiErrorCode} from "@/api/apiErrors";
import {toast} from "react-hot-toast";
import type {ReactNode} from "react";

const api = vi.hoisted(() => ({save: vi.fn(), replace: vi.fn(), publish: vi.fn(), gate: vi.fn(), putGate: vi.fn()}));
vi.mock("@/api/managePageGates", async original => ({...await original() as object, getPageGate: api.gate, putPageGate: api.putGate}));
const page: ManagePage = {ID: "0190c6a4-0000-7000-8000-000000000001", Slug: "page", Title: "Page", Document: {blocks: []}, Visibility: 0, Navigation: 0, NavigationOrder: 0, PublishedAt: "2026-10-11T10:00:00Z", Draft: null};
vi.mock("next/navigation", () => ({useRouter: () => ({replace: api.replace, push: vi.fn()})}));
vi.mock("./ManagerShell", () => ({useManager: () => ({event: {EventID: "e", Name: "Event", PreviewPicture: ""}, canManage: true})}));
vi.mock("./PageLine", () => ({PageAction: ({children}: {children: ReactNode}) => children, PageTabs: ({children}: {children: ReactNode}) => children, PageName: () => null}));
vi.mock("./BlockStackEditor", () => ({BlockStackEditor: ({pageSettings}: {pageSettings?: React.ReactNode}) => pageSettings ?? null}));
vi.mock("./validatePageBlocks", () => ({validateLanding: () => null}));
vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));
vi.mock("react-hot-toast", () => { const toast = {success: vi.fn(), error: vi.fn()}; return {default: toast, toast}; });
vi.mock("@/api/manage", async original => ({...await original() as object, getManagePage: async () => page, getManagePages: async () => [page], getManageConfig: async () => ({ScoreboardVisibility: 1}), getManageContent: async () => ({Variables: {}}), getManageContentVariables: async () => [], saveManagePageDraft: (...args: unknown[]) => api.save(...args), publishManagePage: (...args: unknown[]) => api.publish(...args)}));
import {CustomPageEditor} from "./PageContentEditor";

afterEach(() => {cleanup(); api.save.mockReset(); api.replace.mockReset();});
function mount() {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><CustomPageEditor slug="page" /></QueryClientProvider>);
}

// The fields of an existing page stand on its settings tab.
const settings = async () => void await screen.findByRole("textbox", {name: "Назва сторінки"});

describe("page draft save state", () => {
    const soon = {timeout: 3000};

    it("saves the draft of an existing page by itself, with no save button", async () => {
        api.save.mockResolvedValue({...page, Draft: {Slug: "page", Title: "Other", Document: {blocks: []}, Visibility: 0, Navigation: 0, NavigationAfter: ""}});
        mount();
        await settings();
        fireEvent.change(screen.getByRole("textbox", {name: "Назва сторінки"}), {target: {value: "Other"}});
        expect(screen.queryByRole("button", {name: "Зберегти"})).toBeNull();
        expect(screen.getAllByRole("status").some(item => item.textContent === "Зберігаємо…")).toBe(true);
        await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1), soon);
        await waitFor(() => expect(screen.getAllByRole("status").some(item => item.textContent === "Збережено")).toBe(true));
    });

    it("keeps newer edits and the current editor when a saved slug changes", async () => {
        let acknowledge!: (value: ManagePage) => void;
        api.save.mockReturnValueOnce(new Promise<ManagePage>(resolve => { acknowledge = resolve; })).mockReturnValue(new Promise(() => undefined));
        mount();
        await settings();
        const title = screen.getByRole("textbox", {name: "Назва сторінки"}) as HTMLInputElement;
        const slug = screen.getByRole("textbox", {name: "Адреса сторінки"});
        // A half-typed address is not saved while its field is being written.
        fireEvent.focus(slug);
        fireEvent.change(slug, {target: {value: "saved-page"}});
        await new Promise(resolve => setTimeout(resolve, 1000));
        expect(api.save).not.toHaveBeenCalled();
        fireEvent.blur(slug);
        await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1), soon);
        expect(title.disabled).toBe(false);
        fireEvent.change(title, {target: {value: "Later title"}});
        acknowledge({...page, Draft: {Slug: "saved-page", Title: "Page", Document: {blocks: []}, Visibility: 0, Navigation: 0, NavigationAfter: ""}});
        await waitFor(() => expect(api.save).toHaveBeenCalledTimes(2), soon);
        expect(title.value).toBe("Later title");
        expect(api.replace).not.toHaveBeenCalled();
    });

    it("asks once, after a publication, whether those who agreed should agree again", async () => {
        HTMLDialogElement.prototype.showModal = function () {this.setAttribute("open", "");};
        HTMLDialogElement.prototype.close = function () {this.removeAttribute("open");};
        const gate = {Blocks: ["challenge.submit"], Version: 1, Confirmed: 2, Waived: 0, Total: 6};
        api.gate.mockResolvedValue(gate);
        api.putGate.mockResolvedValue({...gate, Version: 2, Confirmed: 0});
        api.save.mockResolvedValue({...page, Title: "Other"});
        api.publish.mockResolvedValue({...page, Title: "Other"});
        mount();
        await settings();
        fireEvent.change(screen.getByRole("textbox", {name: "Назва сторінки"}), {target: {value: "Other"}});
        fireEvent.click(screen.getByRole("button", {name: "Опублікувати"}));
        const ask = await screen.findByRole("alertdialog", {name: "Запитати згоду знову?", hidden: true});
        expect(api.putGate).not.toHaveBeenCalled();
        fireEvent.click(within(ask).getByRole("button", {name: "Запитати знову", hidden: true}));
        await waitFor(() => expect(api.putGate).toHaveBeenCalledWith("e", page.ID, ["challenge.submit"], true));
    });
    it("says only that the address is taken when the server refuses it", async () => {
        api.save.mockRejectedValue(new ManageApiError(409, 20000 + ApiErrorCode.PageExists));
        mount();
        await settings();
        fireEvent.change(screen.getByRole("textbox", {name: "Назва сторінки"}), {target: {value: "Other"}});
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Ця адреса вже використовується іншою сторінкою."), {timeout: 3000});
    });
});
