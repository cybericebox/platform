// @vitest-environment jsdom
import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {DemoModulesPage} from "./DemoModulesPage";

const uid = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const api = vi.hoisted(() => ({settings: vi.fn(), save: vi.fn(), catalog: vi.fn(), start: vi.fn(), reading: vi.fn()}));
vi.mock("@/api/manageChallenges", async original => ({...(await original() as object), getModuleReading: api.reading}));
vi.mock("@/api/managePreviewSettings", async original => ({...(await original() as object), getPreviewSettings: api.settings, savePreviewSettings: api.save, getPreviewCatalog: api.catalog}));
vi.mock("@/api/manage", async original => ({...(await original() as object), getManageConfig: vi.fn(async () => ({InfrastructureAllowed: true})), getManageLifecycle: vi.fn(async () => ({Status: "published"}))}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e", Registration: 0}, canManage: true})}));
vi.mock("../../ParticipantPreview", () => ({useParticipantPreview: () => ({start: api.start})}));
vi.mock("./AttachExerciseDialog", () => ({AttachExerciseDialog: ({open}: {open: boolean}) => open ? <div role="dialog">picker</div> : null}));
vi.mock("./ExerciseAttachments", () => ({useReturnURL: () => "https://event.example/manage/modules/demo"}));

const selection = (n: number, name: string, extra: object = {}) => ({ExerciseVersionID: uid(n), VariantID: uid(n + 100), VariantIndex: 0, VariantPosition: 0, Name: name, ExerciseID: uid(n + 10), Infrastructure: false, InEvent: false,
    Variants: [{ID: uid(n + 100), Index: 0, Position: 0, Infrastructure: false}], Tasks: [{Name: "Вхід", Difficulty: "medium", HintCount: 0}, {Name: "Ключ", Difficulty: "medium", HintCount: 1}], ...extra});

afterEach(() => {cleanup(); vi.clearAllMocks();});
beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {this.setAttribute("open", "");};
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {this.removeAttribute("open");};
});
beforeEach(() => {
    api.settings.mockResolvedValue({DynamicAllocated: true, Selections: [selection(1, "Портал", {Infrastructure: true}), selection(2, "Криптосейф", {InEvent: true})]});
    api.save.mockImplementation(async (_event: string, input: object) => ({DynamicAllocated: true, ...input}));
});
afterEach(() => window.history.replaceState(null, "", "/"));

const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><DemoModulesPage /></QueryClientProvider>);
const names = () => within(screen.getByRole("list", {name: "Демонстраційні модулі"})).getAllByRole("button", {pressed: false}).map(button => button.querySelector("strong")?.textContent);

describe("the demonstration page", () => {
    it("lists the modules with their tasks, difficulty and stand", async () => {
        mount();
        await screen.findAllByRole("img", {name: /стенд/i});
        expect(names()).toEqual(["Портал", "Криптосейф"]);
        await waitFor(() => expect(screen.getAllByText("Середній").length).toBe(2));
        expect(screen.getByText("Усього: 2")).toBeTruthy();
        expect(screen.getAllByText(/Модуль є і в заході/)).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", {name: "Перевірити завдання"}));
        expect(api.start).toHaveBeenCalledWith("e", 0);
    });

    it("saves a new order at once", async () => {
        api.save.mockReturnValue(new Promise(() => undefined));
        mount();
        await screen.findByText("Криптосейф");
        fireEvent.click(screen.getByRole("button", {name: "Підняти Криптосейф"}));
        await waitFor(() => expect(names()).toEqual(["Криптосейф", "Портал"]));
        await waitFor(() => expect(api.save.mock.calls[0][1].Selections.map((item: {Name: string}) => item.Name)).toEqual(["Криптосейф", "Портал"]));
    });

    it("asks before taking a module out", async () => {
        mount();
        await screen.findByText("Криптосейф");
        fireEvent.click(screen.getByRole("button", {name: "Прибрати «Криптосейф»"}));
        expect(api.save).not.toHaveBeenCalled();
        fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", {name: "Прибрати"}));
        await waitFor(() => expect(api.save.mock.calls[0][1].Selections).toHaveLength(1));
        expect(screen.queryByText("Криптосейф")).toBeNull();
    });

    it("opens the tasks of a module beside the list, each with the eye", async () => {
        mount();
        fireEvent.click(await screen.findByRole("button", {name: "Портал"}));
        expect(await screen.findByText("Вхід")).toBeTruthy();
        expect(screen.getByRole("button", {name: /Вхід/})).toBeTruthy();
    });

    // The read takes the place of the variant in the version; the number of the variant may differ from it.
    it("reads a task of the variant by its place", async () => {
        api.settings.mockResolvedValue({DynamicAllocated: true, Selections: [selection(1, "Портал", {VariantIndex: 1, VariantPosition: 0})]});
        api.reading.mockResolvedValue({VariantCount: 1, Tasks: []});
        mount();
        fireEvent.click(await screen.findByRole("button", {name: "Портал"}));
        fireEvent.click(await screen.findByRole("button", {name: /Вхід/}));
        await waitFor(() => expect(api.reading).toHaveBeenCalledWith(uid(11), uid(1), 0));
    });

    it("adds from the catalog or makes a module of its own, and comes back to the choice", async () => {
        window.history.replaceState(null, "", "/manage/modules/demo?add=1");
        mount();
        expect(await screen.findByRole("dialog")).toBeTruthy();
        expect(window.location.search).toBe("");
        fireEvent.pointerDown(screen.getByRole("button", {name: "Додати"}), {button: 0, ctrlKey: false});
        const own = await screen.findByRole("menuitem", {name: /Свій|Створити/});
        expect(own.getAttribute("href")).toContain(encodeURIComponent("demo?add=1"));
        expect(screen.getByRole("menuitem", {name: "Додати з каталогу"})).toBeTruthy();
    });
});
