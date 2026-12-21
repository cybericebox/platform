// @vitest-environment jsdom
import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {RunState} from "@/api/manageRun";

const api = vi.hoisted(() => ({get: vi.fn(), start: vi.fn(), cancel: vi.fn(), extend: vi.fn(), team: vi.fn()}));
vi.mock("@/api/manageRun", async importOriginal => ({...await importOriginal<typeof import("@/api/manageRun")>(),
    getRunState: () => api.get(), startRun: (...args: unknown[]) => api.start(...args), cancelRunStart: () => api.cancel(),
    extendRun: (...args: unknown[]) => api.extend(...args), setTeamExtension: (...args: unknown[]) => api.team(...args)}));
vi.mock("@/api/manageTeams", () => ({getManageTeams: async () => ({Items: [{ID: "t1", Name: "Night Shift"}, {ID: "t2", Name: "Byte Me"}], Total: 2})}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup"}, canManage: true, canExport: true})}));

const {NowPage} = await import("./NowPage");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
beforeEach(() => { vi.useFakeTimers({toFake: ["Date"]}); vi.setSystemTime(new Date("2026-10-01T10:00:00Z")); });
afterEach(() => { cleanup(); vi.useRealTimers(); Object.values(api).forEach(mock => mock.mockReset()); });

const state = (over: Partial<Record<keyof RunState, unknown>>) => ({ServerNow: "2026-10-01T10:00:00Z", Phase: "before", StartMode: "button", PlannedStartAt: "2026-10-01T11:00:00Z", StartsAt: null, EndsAt: "2026-10-01T18:00:00Z", CountdownSeconds: 10, ReadyBy: null, HasFollowingParts: false, Part: null, Readiness: {Issues: []}, Opens: [], ...over});
const mount = (value: unknown) => {
    api.get.mockResolvedValue(value);
    // The API module is mocked, so the real schema defaults are applied here.
    return import("@/api/manageRun").then(({RunStateSchema}) => { api.get.mockResolvedValue(RunStateSchema.parse(value)); return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><NowPage /></QueryClientProvider>); });
};

describe("before the start", () => {
    it("lists what is not ready and offers the button", async () => {
        await mount(state({Readiness: {Issues: [{Kind: "stands", Count: 2, Items: ["Root Cause", "Byte Me"]}, {Kind: "tasks", Count: 0}]}, Opens: [{Name: "Night shift", Detail: "12 questions", Window: "until 17:00"}]}));
        expect(await screen.findByText("Стенди не готові: 2")).toBeTruthy();
        expect(screen.getByText("Root Cause, Byte Me")).toBeTruthy();
        expect(screen.queryByText(/Не опубліковано завдань/)).toBeNull();
        expect(screen.getByText("Є що виправити: 1")).toBeTruthy();
        expect(screen.getByText("Night shift")).toBeTruthy();
        expect(screen.getByRole("button", {name: "Почати"})).toBeTruthy();
        expect(screen.getByText("Можна почати й так: що не готове, лишиться як є.")).toBeTruthy();
    });
    it("is silent when everything is ready", async () => {
        await mount(state({}));
        expect(await screen.findByText("Усе готове.")).toBeTruthy();
        expect(screen.getByText("Готово до старту")).toBeTruthy();
        expect(screen.queryByText(/Можна почати й так/)).toBeNull();
    });
    it("has no button for an event that starts on its schedule", async () => {
        await mount(state({StartMode: "schedule"}));
        await screen.findByText("Усе готове.");
        expect(screen.queryByRole("button", {name: "Почати"})).toBeNull();
        expect(screen.getByText("Захід почнеться за розкладом.")).toBeTruthy();
    });
    it("presses start and shows the countdown at once", async () => {
        await mount(state({}));
        api.start.mockResolvedValue({StartedAt: "2026-10-01T10:00:10Z", ServerNow: "2026-10-01T10:00:00Z"});
        const {RunStateSchema} = await import("@/api/manageRun");
        api.get.mockResolvedValue(RunStateSchema.parse(state({Phase: "countdown", StartsAt: "2026-10-01T10:00:10Z"})));
        fireEvent.click(await screen.findByRole("button", {name: "Почати"}));
        await waitFor(() => expect(screen.getByRole("timer").textContent).toBe("10"));
        expect(api.start).toHaveBeenCalledWith("e1", {});
        expect(screen.getByRole("button", {name: "Зупинити відлік"})).toBeTruthy();
    });
});

describe("the countdown and the running event", () => {
    it("shows the seconds to T0 and stops the countdown", async () => {
        await mount(state({Phase: "countdown", StartsAt: "2026-10-01T10:00:07Z"}));
        expect((await screen.findByRole("timer")).textContent).toBe("7");
        api.cancel.mockResolvedValue(undefined);
        fireEvent.click(screen.getByRole("button", {name: "Зупинити відлік"}));
        await waitFor(() => expect(api.cancel).toHaveBeenCalled());
    });
    it("shows the time to the end and when it started", async () => {
        await mount(state({Phase: "running", StartsAt: "2026-10-01T09:00:00Z", EndsAt: "2026-10-01T15:34:00Z"}));
        expect((await screen.findAllByRole("timer"))[0].textContent).toBe("05:34:00");
        expect(screen.getByText("Триває")).toBeTruthy();
        expect(screen.getByRole("button", {name: "Продовжити на…"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Почати"})).toBeNull();
    });
    it("says the event is over, once", async () => {
        await mount(state({Phase: "over", EndsAt: "2026-10-01T09:30:00Z"}));
        expect(await screen.findByText(/Захід завершено о/)).toBeTruthy();
    });
});

describe("the extension", () => {
    async function open() {
        await mount(state({Phase: "running", StartsAt: "2026-10-01T09:00:00Z", EndsAt: "2026-10-01T18:00:00Z"}));
        fireEvent.click(await screen.findByRole("button", {name: "Продовжити на…"}));
    }
    it("extends everybody by the chosen time and shows the new end first", async () => {
        await open();
        fireEvent.click(screen.getByRole("button", {name: "1 год"}));
        expect(document.querySelector(".event-now__newend")?.textContent).toMatch(/→/);
        api.extend.mockResolvedValue(undefined);
        fireEvent.click(screen.getByRole("button", {name: "Продовжити"}));
        await waitFor(() => expect(api.extend).toHaveBeenCalledWith("e1", {Minutes: 60}));
    });
    it("needs a team and a reason for one team", async () => {
        await open();
        fireEvent.pointerDown(screen.getByRole("button", {name: "Кому"}), {button: 0, ctrlKey: false});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "Одній команді"}));
        const submit = screen.getByRole("button", {name: "Продовжити"}) as HTMLButtonElement;
        expect(submit.disabled).toBe(true);
        fireEvent.pointerDown(screen.getByRole("button", {name: "Команда"}), {button: 0, ctrlKey: false});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "Byte Me"}));
        fireEvent.change(screen.getByPlaceholderText("Причина"), {target: {value: "network"}});
        expect(submit.disabled).toBe(false);
        api.team.mockResolvedValue(undefined);
        fireEvent.click(submit);
        await waitFor(() => expect(api.team).toHaveBeenCalledWith("e1", "t2", expect.objectContaining({Reason: "network", Until: expect.any(String)})));
    });
    it("offers to shift the following parts only when there are some", async () => {
        await mount(state({Phase: "running", StartsAt: "2026-10-01T09:00:00Z", EndsAt: "2026-10-01T18:00:00Z", HasFollowingParts: true}));
        fireEvent.click(await screen.findByRole("button", {name: "Продовжити на…"}));
        fireEvent.click(screen.getByLabelText("Зсунути наступні частини"));
        api.extend.mockResolvedValue(undefined);
        fireEvent.click(screen.getByRole("button", {name: "Продовжити"}));
        await waitFor(() => expect(api.extend).toHaveBeenCalledWith("e1", {Minutes: 30, ShiftFollowing: true}));
    });
});

it("shows a retry when the state cannot be read", async () => {
    api.get.mockRejectedValue(new Error("down"));
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><NowPage /></QueryClientProvider>);
    expect(await screen.findByText("Не вдалося завантажити стан заходу")).toBeTruthy();
});
