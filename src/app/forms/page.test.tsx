// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError} from "@/api/manage";

const api = vi.hoisted(() => ({pending: vi.fn(), own: vi.fn(), submit: vi.fn()}));
vi.mock("@/api/participantEventForms", async importOriginal => ({...await importOriginal<typeof import("@/api/participantEventForms")>(), getPendingEventForms: () => api.pending(), getOwnEventForm: (...a: unknown[]) => api.own(...a), submitEventForm: (...a: unknown[]) => api.submit(...a)}));
vi.mock("@/components/event/ParticipantShell", () => ({useParticipantContext: () => ({event: {EventID: "e1", Name: "Cup", LogoURL: ""}})}));

const {default: Page} = await import("./page");
afterEach(() => { cleanup(); vi.useRealTimers(); sessionStorage.clear(); Object.values(api).forEach(mock => mock.mockReset()); });

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const form = (over: Record<string, unknown> = {}) => ({ID: ID(1), EventID: ID(9), Title: "Паспортні дані", Enabled: true, Required: true, CurrentVersionID: ID(2), Version: 1, CreatedAt: "2026-10-01T10:00:00Z", UpdatedAt: "2026-10-01T10:00:00Z", SensitiveRetentionDays: 30,
    Document: {blocks: [{type: "field", id: "b1", key: "passport", label: "Номер", input: "text", required: true, sensitive: true}]}, ...over});
const pending = (over: Record<string, unknown> = {}) => ({Form: form(), FormVersionID: ID(2), Presentation: "task", Dismissible: false, Gates: [], CreatedAt: "2026-10-01T10:00:00Z", State: "pending", ReturnReason: "", DeadlineAt: null, BlocksNow: false, Overdue: false, ...over});
const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><Page /></QueryClientProvider>);

describe("forms page: requirements", () => {
    it("says what departs from the normal in the list, and the lock only while it holds access back", async () => {
        api.pending.mockResolvedValue([pending({State: "returned", Overdue: true, BlocksNow: true})]);
        mount();
        expect(await screen.findByText("Повернено на доопрацювання · Прострочено")).toBeTruthy();
        expect(screen.getByLabelText("Обмежує доступ, доки не буде виконано")).toBeTruthy();
    });
    it("shows the return reason and the form again, and the retention line of a sensitive question", async () => {
        api.pending.mockResolvedValue([pending({State: "returned", ReturnReason: "Нечіткий скан"})]);
        api.own.mockResolvedValue(form());
        mount();
                expect(await screen.findByText("Нечіткий скан")).toBeTruthy();
        expect(screen.getByText("Видалимо через 30 днів після заходу")).toBeTruthy();
        expect(screen.getByRole("button", {name: "Надіслати відповідь"})).toBeTruthy();
    });
    it("counts the retention from the acceptance when the server says so", async () => {
        api.pending.mockResolvedValue([pending()]);
        api.own.mockResolvedValue(form({SensitiveAfterAcceptance: true}));
        mount();
        expect(await screen.findByText("Видалимо через 30 днів після прийняття заявки або пізнішої відповіді")).toBeTruthy();
        expect(screen.queryByText("Видалимо через 30 днів після заходу")).toBeNull();
    });
    it("a submitted answer waits for the organiser: no form, no send", async () => {
        api.pending.mockResolvedValue([pending({State: "submitted"})]);
        api.own.mockResolvedValue(form());
        mount();
                expect(await screen.findByText("Відповідь на перевірці")).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Надіслати відповідь"})).toBeNull();
    });
    it("71331 says it is already sent and refetches the list", async () => {
        api.pending.mockResolvedValue([pending()]);
        api.own.mockResolvedValue(form());
        api.submit.mockRejectedValue(new ManageApiError(409, 71331));
        mount();
                fireEvent.change(await screen.findByLabelText(/Номер/), {target: {value: "AB123"}});
        fireEvent.click(screen.getByRole("button", {name: "Надіслати відповідь"}));
        expect(await screen.findByText("Відповідь уже надіслано або прийнято.")).toBeTruthy();
        await waitFor(() => expect(api.pending.mock.calls.length).toBeGreaterThan(1));
    });
    it("opens the first form that needs an answer at once, and says the time for a deadline today", async () => {
        // Midday, so that two hours later is still today whenever the test runs.
        vi.useFakeTimers({toFake: ["Date"], now: new Date(2026, 5, 10, 12)});
        const soon = new Date(Date.now() + 2 * 3600_000).toISOString();
        api.pending.mockResolvedValue([pending({State: "submitted", Form: form({ID: ID(5), Title: "Вже надіслана"})}), pending({DeadlineAt: soon})]);
        api.own.mockImplementation((_event: string, formID: string) => Promise.resolve(formID === ID(1) ? form() : form({ID: formID, Title: "Вже надіслана"})));
        mount();
        expect(await screen.findByLabelText(/Номер/)).toBeTruthy();
        expect(screen.getByText(/Сьогодні до \d\d:\d\d/)).toBeTruthy();
        expect(screen.queryByText("Оберіть форму")).toBeNull();
    });
});
