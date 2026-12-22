// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const state = vi.hoisted(() => ({path: "/challenges", pending: vi.fn(), own: vi.fn()}));
vi.mock("next/navigation", () => ({usePathname: () => state.path}));
vi.mock("@/api/participantEventForms", async importOriginal => ({...await importOriginal<typeof import("@/api/participantEventForms")>(), getPendingEventForms: () => state.pending(), getOwnEventForm: (...a: unknown[]) => state.own(...a)}));
vi.mock("@/utils/features", () => ({EVENT_FORMS_ENABLED: true}));
vi.mock("@/components/event/manage/manualDraft", async () => { const {useState} = await import("react"); return {useSessionDraftState: (_key: string, initial: unknown) => useState(initial)}; });

const {RequirementPresentations} = await import("./RequirementPresentations");
beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {this.open = true;};
    HTMLDialogElement.prototype.close = function () {this.open = false;};
    state.path = "/challenges"; sessionStorage.clear();
});
afterEach(() => { cleanup(); state.pending.mockReset(); state.own.mockReset(); });

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const form = (n: number, title: string) => ({ID: ID(n), EventID: ID(99), Title: title, Enabled: true, Required: true, CurrentVersionID: ID(n + 10), Version: 1, CreatedAt: "2026-10-01T10:00:00Z", UpdatedAt: "2026-10-01T10:00:00Z", SensitiveRetentionDays: 0,
    Document: {blocks: [{type: "field", id: "b" + n, key: "k" + n, label: "Питання " + n, input: "text", required: false}]}});
const pending = (n: number, title: string, over: Record<string, unknown> = {}) => ({Form: form(n, title), FormVersionID: ID(n + 10), Presentation: "banner", Dismissible: false, Gates: [], CreatedAt: "2026-10-01T10:00:00Z", State: "pending", ReturnReason: "", DeadlineAt: null, BlocksNow: false, Overdue: false, ...over});
const event = {EventID: "e1", Name: "Cup"} as never;
const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><RequirementPresentations event={event} /></QueryClientProvider>);

describe("RequirementPresentations", () => {
    it("a banner form is one line with a link to it; several are counted", async () => {
        state.pending.mockResolvedValue([pending(1, "Анкета")]);
        mount();
        expect(await screen.findByText("Заповніть форму «Анкета»")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Заповнити"}).getAttribute("href")).toBe(`/forms?form=${ID(1)}`);
        cleanup();
        state.pending.mockResolvedValue([pending(1, "Анкета"), pending(2, "Згода")]);
        mount();
        expect(await screen.findByText("Форм для заповнення: 2")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Заповнити"}).getAttribute("href")).toBe("/forms");
    });
    it("shows nothing on the forms page, for a form that waits for the organiser, or for a task presentation", async () => {
        state.path = "/forms";
        state.pending.mockResolvedValue([pending(1, "Анкета")]);
        mount();
        await new Promise(resolve => setTimeout(resolve, 30));
        expect(screen.queryByTestId("requirement-banner")).toBeNull();
        cleanup(); state.path = "/challenges";
        state.pending.mockResolvedValue([pending(1, "Анкета", {State: "submitted"}), pending(2, "Завдання", {Presentation: "task"})]);
        mount();
        await waitFor(() => expect(state.pending).toHaveBeenCalled());
        expect(screen.queryByTestId("requirement-banner")).toBeNull();
        expect(screen.queryByRole("dialog")).toBeNull();
    });
    it("a modal form opens in a window once per visit and can be closed when it blocks nothing", async () => {
        state.pending.mockResolvedValue([pending(1, "Анкета", {Presentation: "modal"})]);
        state.own.mockResolvedValue(form(1, "Анкета"));
        mount();
        expect(await screen.findByLabelText("Питання 1")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Закрити"}));
        await waitFor(() => expect(screen.queryByLabelText("Питання 1")).toBeNull());
        // closed once: the same visit does not open it again, the banner names it instead
        expect(await screen.findByText("Заповніть форму «Анкета»")).toBeTruthy();
    });
    it("the window opens with the focus on its first field", async () => {
        state.pending.mockResolvedValue([pending(1, "Анкета", {Presentation: "modal"})]);
        state.own.mockResolvedValue(form(1, "Анкета"));
        mount();
        const field = await screen.findByLabelText("Питання 1");
        await waitFor(() => expect(document.activeElement).toBe(field));
    });
    it("a window that blocks and cannot be dismissed has no close button; one at a time, the banner counts the rest", async () => {
        state.pending.mockResolvedValue([pending(1, "Перша", {Presentation: "modal", BlocksNow: true}), pending(2, "Друга", {Presentation: "modal"})]);
        state.own.mockResolvedValue(form(1, "Перша"));
        mount();
        expect(await screen.findByLabelText("Питання 1")).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Закрити"})).toBeNull();
        expect(screen.getByText("Заповніть форму «Друга»")).toBeTruthy();
    });
});
