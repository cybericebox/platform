// @vitest-environment jsdom
import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {RunPulseSchema, RunStateSchema, type RunState} from "@/api/manageRun";

const api = vi.hoisted(() => ({get: vi.fn(), press: vi.fn(), cancel: vi.fn(), extend: vi.fn(), finish: vi.fn(), banner: vi.fn(), pulse: vi.fn(), people: vi.fn(), banners: vi.fn(), config: vi.fn(), attachments: vi.fn()}));
vi.mock("@/api/manage", async importOriginal => ({...await importOriginal<typeof import("@/api/manage")>(), getManageConfig: () => api.config()}));
vi.mock("@/api/manageChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/manageChallenges")>(), getEventExerciseAttachments: () => api.attachments()}));
vi.mock("@/api/manageRun", async importOriginal => ({...await importOriginal<typeof import("@/api/manageRun")>(),
    getRunState: () => api.get(), getRunPulse: () => api.pulse(), pressRun: (...args: unknown[]) => api.press(...args), cancelRun: (...args: unknown[]) => api.cancel(...args), extendRun: (...args: unknown[]) => api.extend(...args), finishRun: (...args: unknown[]) => api.finish(...args)}));
vi.mock("@/api/manageParticipants", async importOriginal => ({...await importOriginal<typeof import("@/api/manageParticipants")>(), getManageParticipants: () => api.people()}));
vi.mock("@/api/manageBanners", async importOriginal => ({...await importOriginal<typeof import("@/api/manageBanners")>(), createManageBanner: (...args: unknown[]) => api.banner(...args), getManageBanners: () => api.banners()}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup"}, canManage: true, canExport: true})}));
vi.mock("./RunningBlocks", () => ({RunningBlocks: () => <p>blocks</p>, ReportsBlock: ({reports}: {reports: unknown[]}) => <p>reports {reports.length}</p>}));
const waiting = vi.hoisted(() => ({reports: [] as unknown[]}));
vi.mock("../review/useWaitingReports", () => ({useWaitingReports: () => waiting.reports}));

const {NowPage} = await import("./NowPage");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
beforeEach(() => {
    vi.useFakeTimers({toFake: ["Date"]}); vi.setSystemTime(new Date("2026-10-01T10:00:00Z"));
    api.banners.mockResolvedValue([]); api.config.mockResolvedValue({InfrastructureAllowed: true}); api.attachments.mockResolvedValue([]);
});
afterEach(() => { cleanup(); vi.useRealTimers(); Object.values(api).forEach(mock => mock.mockReset()); });

const part = (over: Record<string, unknown> = {}) => ({PartID: null, Name: "Cup", Kind: 0, StartMode: 1, Phase: "waiting", StartAt: "2026-10-01T11:00:00Z", EndAt: "2026-10-01T18:00:00Z", CountdownSeconds: 10, CanCancel: false,
    Press: {T0: "2026-10-01T10:00:10Z", EndKeepDuration: "2026-10-01T17:00:10Z", EndKeepEnd: "2026-10-01T18:00:00Z", ShiftSeconds: -3590}, ...over});
const ready = {Ready: true, UnpublishedTasks: 0, UnpublishedTaskNames: [], StandsNotReady: 0, Teams: []};
const state = (event: Record<string, unknown> = {}, over: Partial<Record<keyof RunState, unknown>> = {}) => RunStateSchema.parse({Now: "2026-10-01T10:00:00Z", Event: part(event), Parts: [], Readiness: ready, ...over});
const mount = (value: RunState) => {
    api.get.mockResolvedValue(value);
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><NowPage /></QueryClientProvider>);
};

describe("a part that waits for its button while the event runs", () => {
    it("keeps the running view and names the part on its start card", async () => {
        api.pulse.mockResolvedValue(null);
        mount(state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", Press: null}, {Parts: [part({PartID: "01900000-0000-7000-8000-000000000009", Name: "Фінал"})]}));
        expect(await screen.findByRole("button", {name: "Почати"})).toBeTruthy();
        expect(screen.getByRole("heading", {level: 1}).textContent).toBe("Зараз");
        expect(screen.getByRole("heading", {level: 2, name: "Фінал"})).toBeTruthy();
        expect(screen.getByRole("button", {name: /Оголосити/})).toBeTruthy();
    });
});

describe("before the start", () => {
    it("is only the start panel when everything is ready, with no problems block and no chips", async () => {
        mount(state());
        expect(await screen.findByRole("button", {name: "Почати"})).toBeTruthy();
        expect(screen.getByRole("heading", {level: 1}).textContent).toBe("Зараз");
        expect(document.querySelector(".event-now__problems")).toBeNull();
        expect(document.querySelector(".event-now__grid")?.classList.contains("is-single")).toBe(true);
        expect(screen.queryByText(/Є що виправити/)).toBeNull();
        expect(screen.queryByText(/натиснете/)).toBeNull();
        expect(screen.getByText(/близько/).textContent).toMatch(/^близько /);
    });
    it("shows the end each choice would give and sends the one chosen", async () => {
        mount(state());
        fireEvent.click(await screen.findByRole("button", {name: /^Завершити о/}));
        api.press.mockResolvedValue(state({Phase: "countdown", StartAt: "2026-10-01T10:00:10Z", Press: null, CanCancel: true}));
        fireEvent.click(screen.getByRole("button", {name: "Почати"}));
        await waitFor(() => expect(api.press).toHaveBeenCalledWith("e1", {PartID: null, KeepEnd: true, StartAnyway: false}));
        expect((await screen.findByRole("timer")).textContent).toBe("10");
    });
    it("names the laboratory without room for the schedule", async () => {
        mount(state({}, {ReservationConflict: true}));
        expect((await screen.findByText("Лабораторії не вистачає місця на час заходу")).closest("a")?.getAttribute("href")).toBe("/manage/schedule");
    });
    it("lists what is not ready and asks once more before starting anyway", async () => {
        mount(state({}, {Readiness: {Ready: false, UnpublishedTasks: 2, UnpublishedTaskNames: ["Deep", "Dump"], StandsNotReady: 1, Teams: ["Root Cause"]}}));
        expect((await screen.findByText("Не опубліковано завдань: 2")).closest("a")?.getAttribute("href")).toBe("/manage/exercises");
        expect(screen.getByText("Стенди не готові: 1").closest("a")?.getAttribute("href")).toBe("/manage/labs");
        expect(screen.getByText("Root Cause")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Почати"}));
        expect(api.press).not.toHaveBeenCalled();
        expect(await screen.findByText("Почати, хоча не все готове?")).toBeTruthy();
        api.press.mockResolvedValue(state({Phase: "countdown", StartAt: "2026-10-01T10:00:10Z", Press: null, CanCancel: true}));
        const confirm = screen.getAllByRole("button", {name: "Почати"}).find(button => button.closest("dialog"))!;
        fireEvent.click(confirm);
        await waitFor(() => expect(api.press).toHaveBeenCalledWith("e1", {PartID: null, KeepEnd: false, StartAnyway: true}));
    });
    it("lists the invited without an account and the letters that did not go out, each as a link to the people", async () => {
        api.people.mockResolvedValue({Items: [], Total: 0, Counts: {Participants: 3, Applications: 0, Invitations: 5, NotRegistered: 4, MailFailed: 2}});
        mount(state());
        const first = await screen.findByText("Запрошені, але без акаунта: 4");
        expect(first.closest("a")?.getAttribute("href")).toBe("/manage/people");
        expect(screen.getByText("Лист не вдалося надіслати: 2").closest("a")?.getAttribute("href")).toBe("/manage/people?filter=attention");
        expect(document.querySelector(".event-now__grid")?.classList.contains("is-single")).toBe(false);
    });
    it("shows no people lines when the counters are zero", async () => {
        api.people.mockResolvedValue({Items: [], Total: 0, Counts: {Participants: 3, Applications: 0, Invitations: 5, NotRegistered: 0, MailFailed: 0}});
        mount(state());
        await screen.findByRole("button", {name: "Почати"});
        await waitFor(() => expect(api.people).toHaveBeenCalled());
        expect(screen.queryByText(/без акаунта/)).toBeNull();
        expect(document.querySelector(".event-now__problems")).toBeNull();
    });
    it("has no button for a part that starts on its schedule", async () => {
        mount(state({Phase: "upcoming", Press: null}));
        await screen.findByText("Початок");
        expect(screen.queryByRole("button", {name: "Почати"})).toBeNull();
    });
});

describe("parts", () => {
    it("shows the current part large and the next as one line, with one start button", async () => {
        const day1 = part({PartID: "00000000-0000-4000-8000-000000000001", Name: "Day 1"});
        const day2 = part({PartID: "00000000-0000-4000-8000-000000000002", Name: "Final", StartAt: "2026-10-02T09:00:00Z", Press: null});
        mount(state({}, {Parts: [day1, day2]}));
        expect(await screen.findByRole("heading", {name: "Day 1"})).toBeTruthy();
        expect(screen.getAllByRole("button", {name: "Почати"})).toHaveLength(1);
        expect(screen.getByText(/^Далі: Final,/)).toBeTruthy();
        api.press.mockResolvedValue(state());
        fireEvent.click(screen.getByRole("button", {name: "Почати"}));
        await waitFor(() => expect(api.press).toHaveBeenCalledWith("e1", expect.objectContaining({PartID: "00000000-0000-4000-8000-000000000001"})));
    });
    it("moves on to the next part when the first is closed", async () => {
        const day1 = part({PartID: "00000000-0000-4000-8000-000000000001", Name: "Day 1", Phase: "closed", Press: null});
        const day2 = part({PartID: "00000000-0000-4000-8000-000000000002", Name: "Final"});
        mount(state({}, {Parts: [day1, day2]}));
        expect(await screen.findByRole("heading", {name: "Final"})).toBeTruthy();
        expect(screen.queryByText(/^Далі:/)).toBeNull();
    });
});

describe("the countdown, the running event and the end", () => {
    it("shows the seconds to T0 and stops the countdown while that is possible", async () => {
        mount(state({Phase: "countdown", StartAt: "2026-10-01T10:00:07Z", Press: null, CanCancel: true}));
        expect((await screen.findByRole("timer")).textContent).toBe("7");
        api.cancel.mockResolvedValue(state());
        fireEvent.click(screen.getByRole("button", {name: "Зупинити відлік"}));
        await waitFor(() => expect(api.cancel).toHaveBeenCalledWith("e1", {PartID: null}));
    });
    it("cannot stop the last second", async () => {
        mount(state({Phase: "countdown", StartAt: "2026-10-01T10:00:01Z", Press: null, CanCancel: false}));
        expect(((await screen.findByRole("button", {name: "Зупинити відлік"})) as HTMLButtonElement).disabled).toBe(true);
    });
    it("shows the time to the end, the actions and the blocks, and no word «running»", async () => {
        mount(state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", StartedAt: "2026-10-01T09:00:00Z", EndAt: "2026-10-01T15:34:00Z", Press: null}));
        expect((await screen.findAllByRole("timer"))[0].textContent).toBe("05:34:00");
        expect(screen.getByRole("button", {name: "Продовжити на…"})).toBeTruthy();
        expect(screen.getByRole("button", {name: "Оголосити"})).toBeTruthy();
        expect(screen.getByText("blocks")).toBeTruthy();
        expect(screen.queryByText("Триває")).toBeNull();
        expect(screen.getByText(/–/).textContent).toMatch(/^\d{2}:\d{2} – \d{2}:\d{2}$/);
    });
    it("shows the teams at work and the solves beside the time to the end", async () => {
        api.pulse.mockResolvedValue(RunPulseSchema.parse({AsOf: "2026-10-01T10:00:00Z", Teams: {Active: 12, Total: 40}, Solves: 85, LastSolveAt: "2026-10-01T09:58:00Z"}));
        mount(state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", EndAt: "2026-10-01T15:34:00Z", Press: null}));
        expect((await screen.findByText("12 / 40"))).toBeTruthy();
        expect(screen.getByText("Команди в роботі")).toBeTruthy();
        expect(screen.getByText("85")).toBeTruthy();
        expect(screen.getByText(/^останнє о \d{2}:\d{2}$/)).toBeTruthy();
    });
    it("says the event is over, once", async () => {
        mount(state({Phase: "closed", EndAt: "2026-10-01T09:30:00Z", Press: null}));
        expect(await screen.findByText(/Захід завершено о/)).toBeTruthy();
    });
});

describe("the extension and the announcement", () => {
    const running = () => state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", EndAt: "2026-10-01T18:00:00Z", Press: null});
    it("extends the part by the chosen time and shows the new end first", async () => {
        mount(running());
        fireEvent.click(await screen.findByRole("button", {name: "Продовжити на…"}));
        fireEvent.click(screen.getByRole("button", {name: "1 год"}));
        expect(document.querySelector(".event-now__newend")?.textContent).toMatch(/→/);
        api.extend.mockResolvedValue(running());
        fireEvent.click(screen.getByRole("button", {name: "Продовжити"}));
        await waitFor(() => expect(api.extend).toHaveBeenCalledWith("e1", {PartID: null, Minutes: 60}));
    });
    it("announces to the participants through a banner", async () => {
        mount(running());
        fireEvent.click(await screen.findByRole("button", {name: "Оголосити"}));
        fireEvent.change(screen.getByPlaceholderText("Текст оголошення"), {target: {value: "Lunch at 13:00"}});
        api.banner.mockResolvedValue({});
        fireEvent.click(screen.getAllByRole("button", {name: "Оголосити"}).find(button => button.closest("dialog"))!);
        await waitFor(() => expect(api.banner).toHaveBeenCalledWith("e1", expect.objectContaining({Text: "Lunch at 13:00", Audience: "participants", Level: "info", IsActive: true})));
    });
});

describe("the finish by hand", () => {
    const running = () => state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", EndAt: "2026-10-01T18:00:00Z", Press: null});
    it("finishes only after the confirmation, and then no run button is left", async () => {
        mount(running());
        fireEvent.click(await screen.findByRole("button", {name: "Завершити зараз"}));
        expect(screen.getByText("Завершити захід зараз?")).toBeTruthy();
        expect(api.finish).not.toHaveBeenCalled();
        const over = state({Phase: "closed", EndAt: "2026-10-01T10:00:00Z", Press: null});
        api.finish.mockResolvedValue(over);
        api.get.mockResolvedValue(over);
        fireEvent.click(screen.getAllByRole("button", {name: "Завершити зараз"}).find(button => button.closest("dialog"))!);
        await waitFor(() => expect(api.finish).toHaveBeenCalledWith("e1"));
        expect(await screen.findByText(/Захід завершено о/)).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Продовжити на…"})).toBeNull();
        expect(screen.queryByRole("button", {name: "Завершити зараз"})).toBeNull();
    });
    it("keeps the dialog with the reason when the finish is refused", async () => {
        mount(running());
        fireEvent.click(await screen.findByRole("button", {name: "Завершити зараз"}));
        api.finish.mockRejectedValue(new Error("down"));
        fireEvent.click(screen.getAllByRole("button", {name: "Завершити зараз"}).find(button => button.closest("dialog"))!);
        expect((await screen.findByRole("alert")).textContent).toBeTruthy();
        expect(screen.getByText("Завершити захід зараз?")).toBeTruthy();
    });
});

it("shows a retry when the state cannot be read", async () => {
    api.get.mockRejectedValue(new Error("down"));
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><NowPage /></QueryClientProvider>);
    expect(await screen.findByText("Не вдалося завантажити стан заходу")).toBeTruthy();
});

describe("the schedule and the reports", () => {
    afterEach(() => { waiting.reports = []; });

    it("leads to the schedule before the start", async () => {
        mount(state({Phase: "upcoming", StartMode: 0}));
        expect((await screen.findByRole("link", {name: "Публікація і час"})).getAttribute("href")).toBe("/manage/schedule");
        expect(screen.queryByText(/^reports/)).toBeNull();
    });
    it("keeps saying who waits after the end", async () => {
        waiting.reports = [{}, {}];
        mount(state({Phase: "closed", EndAt: "2026-10-01T09:00:00Z"}));
        expect(await screen.findByText("reports 2")).toBeTruthy();
    });
});

describe("what is unusual, and only that", () => {
    const banner = (ID: string, over: Record<string, unknown> = {}) => ({ID, Text: "Перерва 10 хвилин", IsActive: true, ActiveFrom: null, ActiveTo: null, ...over});

    it("shows a banner that is on the site now with the way to switch it off", async () => {
        api.banners.mockResolvedValue([
            banner("b1"),
            banner("b2", {Text: "Вимкнений", IsActive: false}),
            banner("b3", {Text: "Минулий", ActiveTo: "2026-10-01T09:00:00Z"}),
            banner("b4", {Text: "Майбутній", ActiveFrom: "2026-10-01T12:00:00Z"}),
        ]);
        mount(state());
        expect(await screen.findByText("Перерва 10 хвилин")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Зараз на сайті показується банер"}).getAttribute("href")).toBe("/manage/banners");
        for (const hidden of ["Вимкнений", "Минулий", "Майбутній"]) expect(screen.queryByText(hidden)).toBeNull();
    });

    it("says that tasks need stands the event is not allowed to have", async () => {
        api.config.mockResolvedValue({InfrastructureAllowed: false});
        api.attachments.mockResolvedValue([{Status: 0, Infrastructure: true}, {Status: 0, Infrastructure: false}, {Status: 2, Infrastructure: true}]);
        mount(state());
        const line = await screen.findByRole("link", {name: /Стенди не дозволені.*: 1$/});
        expect(line.getAttribute("href")).toBe("/manage/exercises");
    });

    it("is silent when stands are allowed and no banner is on", async () => {
        api.attachments.mockResolvedValue([{Status: 0, Infrastructure: true}]);
        mount(state());
        expect(await screen.findByRole("button", {name: "Почати"})).toBeTruthy();
        expect(document.querySelector(".event-now__issue")).toBeNull();
    });
});
