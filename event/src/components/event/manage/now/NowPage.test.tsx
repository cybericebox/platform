// @vitest-environment jsdom
import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {RunPulseSchema, RunStateSchema, type RunState} from "@/api/manageRun";

const api = vi.hoisted(() => ({get: vi.fn(), press: vi.fn(), cancel: vi.fn(), extend: vi.fn(), finish: vi.fn(), banner: vi.fn(), pulse: vi.fn(), people: vi.fn(), banners: vi.fn(), config: vi.fn(), attachments: vi.fn()}));
vi.mock("@/api/manage", async importOriginal => ({...await importOriginal<typeof import("@/api/manage")>(), getManageConfig: () => api.config()}));
vi.mock("@/api/manageChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/manageChallenges")>(), getEventExerciseAttachments: () => api.attachments()}));
vi.mock("@/api/manageRun", async importOriginal => ({...await importOriginal<typeof import("@/api/manageRun")>(),
    getRunState: () => api.get(), getRunPulse: () => api.pulse(), pressRun: (...args: unknown[]) => api.press(...args), cancelRun: (...args: unknown[]) => api.cancel(...args), extendRun: (...args: unknown[]) => api.extend(...args), finishRun: (...args: unknown[]) => api.finish(...args)}));
vi.mock("@/api/manageParticipants", async importOriginal => ({...await importOriginal<typeof import("@/api/manageParticipants")>(), getManageParticipants: () => api.people()}));
const overview = vi.hoisted(() => ({data: null as unknown}));
vi.mock("@/api/manageOverview", async importOriginal => {
    const real = await importOriginal<typeof import("@/api/manageOverview")>();
    return {...real, getManageOverview: async () => real.ManageOverviewSchema.parse(overview.data ?? {Numbers: {}})};
});
vi.mock("@/api/manageBanners", async importOriginal => ({...await importOriginal<typeof import("@/api/manageBanners")>(), createManageBanner: (...args: unknown[]) => api.banner(...args), getManageBanners: () => api.banners()}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup"}, canManage: true, canExport: true})}));
vi.mock("./RunningBlocks", () => ({RunningBlocks: () => <p>blocks</p>, ReportsIssue: ({reports}: {reports: {total: number}}) => reports.total ? <p>reports {reports.total}</p> : null}));
const prepared = vi.hoisted(() => ({steps: [] as unknown[]}));
vi.mock("../setup/useSetup", () => ({useSetup: () => ({steps: prepared.steps, summary: {done: 0, total: 0, blocked: false, complete: true}})}));
const waiting = vi.hoisted(() => ({reports: {items: [] as unknown[], total: 0}}));
vi.mock("../review/useWaitingReports", () => ({useWaitingReports: () => waiting.reports}));

vi.mock("@/api/manageResults", async importOriginal => ({...await importOriginal<typeof import("@/api/manageResults")>(),
    getModeratorResults: async () => ({ParticipantsSee: true, Counts: {Ranked: 2}, Teams: [{TeamID: "t2", Name: "Бета", Rank: 2, Points: 80, Solved: 3, Moderators: false}, {TeamID: "t1", Name: "Альфа", Rank: 1, Points: 90, Solved: 4, Moderators: false}]}),
    getResultsSettings: async () => ({NoticeRecipients: null, NoticeSentAt: null})}));
vi.mock("@/components/event/manage/managerContext", async importOriginal => ({...await importOriginal<typeof import("@/components/event/manage/managerContext")>(), useCanExport: () => true}));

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

const full = {
    Numbers: {Participants: 7, Teams: 3, Modules: 4, Tasks: 10, Organisers: 1, Pages: 2, Solves: 16, Answers: 31},
    Attention: {Violations: {Count: 1, Rule: "foreign_flag", TeamName: "Альфа", CaseID: "01900000-0000-7000-8000-000000000001"}},
    NewPeople: [{At: "2026-10-01T09:00:00Z", Kind: "participants", TeamName: "", Count: 3}, {At: "2026-10-01T09:30:00Z", Kind: "team_created", TeamName: "Бета", Count: 0}],
    Top: [{Rank: 1, TeamID: "01900000-0000-7000-8000-000000000002", Name: "Альфа", Points: 90}, {Rank: 2, TeamID: "01900000-0000-7000-8000-000000000003", Name: "Бета", Points: 80}],
    Recent: [{At: "2026-10-01T09:58:00Z", Kind: "solve", TeamName: "Бета", ObjectName: "Puzzle", Count: 0}],
};

describe("what the one read of the page brings", () => {
    afterEach(() => {overview.data = null;});
    it("shows the numbers, the violation with the way to its case, the places and what happened", async () => {
        overview.data = full;
        api.pulse.mockResolvedValue(null);
        mount(state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", Press: null}));
        const places = within(await screen.findByRole("table", {name: "Перші місця"})).getAllByRole("row").slice(1);
        expect(places.map(item => item.textContent)).toEqual(["1Альфа90", "2Бета80"]);
        expect(screen.getByRole("link", {name: /1 порушення чекає на рішення/}).getAttribute("href")).toBe("/manage/fairplay?case=01900000-0000-7000-8000-000000000001");
        expect(screen.getByText("Бета: розвʼязано Puzzle")).toBeTruthy();
        expect(screen.getByText("31")).toBeTruthy();
    });
    it("says who has joined before the start", async () => {
        overview.data = full;
        mount(state());
        expect(await screen.findByText("3 нові учасники")).toBeTruthy();
        expect(screen.getByText("Нова команда Бета")).toBeTruthy();
    });
    it("leaves out what the reader may not open", async () => {
        overview.data = {Numbers: {Participants: null}, Attention: null, NewPeople: null, Top: null, Recent: null};
        api.pulse.mockResolvedValue(null);
        mount(state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", Press: null}));
        await screen.findByRole("timer");
        expect(screen.queryByRole("table")).toBeNull();
        expect(screen.queryByText(/порушення/)).toBeNull();
    });
});

describe("a part that waits for its button while the event runs", () => {
    it("keeps the running view and names the part on its start card", async () => {
        api.pulse.mockResolvedValue(null);
        mount(state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", Press: null}, {Parts: [part({PartID: "01900000-0000-7000-8000-000000000009", Name: "Фінал"})]}));
        expect(await screen.findByRole("button", {name: "Почати"})).toBeTruthy();
        expect(screen.getByRole("heading", {level: 1}).textContent).toBe("Головна");
        expect(screen.getByRole("heading", {level: 2, name: "Фінал"})).toBeTruthy();
        fireEvent.keyDown(screen.getByRole("button", {name: "Інші дії"}), {key: "ArrowDown"});
        expect(screen.getByRole("menuitem", {name: "Оголосити"})).toBeTruthy();
    });
});

describe("before the start", () => {
    it("repeats before the start what the preparation warns about", async () => {
        prepared.steps = [{id: "challenges", href: "/manage/modules", warning: {detail: "challengesHintsFree", vars: {free: "Caesar", costless: 1}}}];
        mount(state());
        expect(await screen.findByText("Підказки безкоштовні: 1")).toBeTruthy();
        expect(screen.getByText("Caesar")).toBeTruthy();
        prepared.steps = [];
    });

    it("is only the start panel when everything is ready, with no problems block and no chips", async () => {
        mount(state());
        expect(await screen.findByRole("button", {name: "Почати"})).toBeTruthy();
        expect(screen.getByRole("heading", {level: 1}).textContent).toBe("Головна");
        expect(document.querySelector(".event-now__issue")).toBeNull();
        expect(screen.getByText("Усе спокійно")).toBeTruthy();
        expect(screen.queryByText(/Є що виправити/)).toBeNull();
        expect(screen.queryByText(/натиснете/)).toBeNull();
        expect(screen.getByText(/орієнтовно/).textContent).toMatch(/^Захід почнеться орієнтовно /);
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
        expect((await screen.findByText("Бракує ресурсів для стендів на час заходу")).closest("a")?.getAttribute("href")).toBe("/manage/schedule");
    });
    it("lists what is not ready and asks once more before starting anyway", async () => {
        mount(state({}, {Readiness: {Ready: false, UnpublishedTasks: 2, UnpublishedTaskNames: ["Deep", "Dump"], StandsNotReady: 1, Teams: ["Root Cause"]}}));
        expect((await screen.findByText("Не опубліковано завдань: 2")).closest("a")?.getAttribute("href")).toBe("/manage/modules");
        expect(screen.getByText("Стенди не готові: 1").closest("a")?.getAttribute("href")).toBe("/manage/stands");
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
        expect(first.closest("a")?.getAttribute("href")).toBe("/manage/participants");
        expect(screen.getByText("Лист не вдалося надіслати: 2").closest("a")?.getAttribute("href")).toBe("/manage/participants?filter=attention");
        expect(screen.getByText("учасники")).toBeTruthy();
    });
    it("shows no people lines when the counters are zero", async () => {
        api.people.mockResolvedValue({Items: [], Total: 0, Counts: {Participants: 3, Applications: 0, Invitations: 5, NotRegistered: 0, MailFailed: 0}});
        mount(state());
        await screen.findByRole("button", {name: "Почати"});
        await waitFor(() => expect(api.people).toHaveBeenCalled());
        expect(screen.queryByText(/без акаунта/)).toBeNull();
        expect(document.querySelector(".event-now__issue")).toBeNull();
    });
    it("has no button for a part that starts on its schedule", async () => {
        mount(state({Phase: "upcoming", Press: null}));
        await screen.findByRole("link", {name: /почнеться/});
        expect(screen.queryByRole("button", {name: "Почати"})).toBeNull();
    });
});

describe("parts", () => {
    it("shows the current part large and the next as one line, with one start button", async () => {
        const day1 = part({PartID: "00000000-0000-4000-8000-000000000001", Name: "Day 1"});
        const day2 = part({PartID: "00000000-0000-4000-8000-000000000002", Name: "Final", StartAt: "2026-10-02T09:00:00Z", Press: null});
        mount(state({}, {Parts: [day1, day2]}));
        expect(await screen.findByText(/^Day 1 почнеться /, {selector: ".event-now__state a"})).toBeTruthy();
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
        expect(await screen.findByText(/^Final почнеться /, {selector: ".event-now__state a"})).toBeTruthy();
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
        expect(screen.getByRole("button", {name: "Продовжити"})).toBeTruthy();
        more();
        expect(screen.getByRole("menuitem", {name: "Завершити зараз"})).toBeTruthy();
        expect(screen.getByRole("menuitem", {name: "Оголосити"})).toBeTruthy();
        fireEvent.keyDown(screen.getByRole("menu"), {key: "Escape"});
        expect(screen.getByText("blocks")).toBeTruthy();
        expect(screen.getByText("Триває", {selector: ".ib-tag"})).toBeTruthy();
        expect(screen.getByText(/^Захід закінчиться о \d{2}:\d{2}$/)).toBeTruthy();
    });
    it("counts the time since the start when the event has no end", async () => {
        mount(state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", StartedAt: "2026-10-01T09:00:00Z", EndAt: null, Press: null}));
        expect((await screen.findAllByRole("timer"))[0].textContent).toBe("01:00:00");
        expect(screen.getByText(/^Триває з \d{2}:\d{2} · без завершення$/)).toBeTruthy();
        expect(screen.queryByText(/закінчиться/)).toBeNull();
    });
    it("shows the teams at work and the solves beside the time to the end", async () => {
        api.pulse.mockResolvedValue(RunPulseSchema.parse({AsOf: "2026-10-01T10:00:00Z", Teams: {Active: 12, Total: 40}, Solves: 85, LastSolveAt: "2026-10-01T09:58:00Z"}));
        mount(state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", EndAt: "2026-10-01T15:34:00Z", Press: null}));
        expect((await screen.findByText("12 / 40"))).toBeTruthy();
        expect(screen.getByText("команд у роботі")).toBeTruthy();
        expect(screen.getByText("85")).toBeTruthy();
    });
    it("says the event is over, once", async () => {
        mount(state({Phase: "closed", EndAt: "2026-10-01T09:30:00Z", Press: null}));
        expect(await screen.findByText("Захід завершено")).toBeTruthy();
        expect(screen.getByRole("link", {name: /Експорт звіту й архіву/}).getAttribute("href")).toBe("/manage/results/analytics/report");
        expect(screen.getByRole("link", {name: "Відкрити «Звіт»"})).toBeTruthy();
    });
});

const more = () => fireEvent.keyDown(screen.getByRole("button", {name: "Інші дії"}), {key: "ArrowDown"});
const choose = async (name: string) => { await screen.findByRole("button", {name: "Інші дії"}); more(); fireEvent.click(await screen.findByRole("menuitem", {name})); };

describe("the extension and the announcement", () => {
    const running = () => state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", EndAt: "2026-10-01T18:00:00Z", Press: null});
    it("extends the part by the chosen time and shows the new end first", async () => {
        mount(running());
        fireEvent.click(await screen.findByRole("button", {name: "Продовжити"}));
        fireEvent.click(screen.getByRole("button", {name: "1 год"}));
        expect(document.querySelector(".event-now__newend")?.textContent).toMatch(/→/);
        api.extend.mockResolvedValue(running());
        fireEvent.click(screen.getAllByRole("button", {name: "Продовжити"}).find(button => button.closest("dialog"))!);
        await waitFor(() => expect(api.extend).toHaveBeenCalledWith("e1", {PartID: null, Minutes: 60}));
    });
    it("announces to the participants through a banner", async () => {
        mount(running());
        await choose("Оголосити");
        fireEvent.change(screen.getByRole("textbox", {name: "Текст оголошення"}), {target: {value: "Lunch at 13:00"}});
        api.banner.mockResolvedValue({});
        fireEvent.click(screen.getAllByRole("button", {name: "Оголосити"}).find(button => button.closest("dialog"))!);
        await waitFor(() => expect(api.banner).toHaveBeenCalledWith("e1", expect.objectContaining({Text: "Lunch at 13:00", Audience: "participants", Level: "info", IsActive: true})));
    });
});

describe("the finish by hand", () => {
    it("waits in «⋯» beside the announcement, in the last hour too", async () => {
        mount(state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", EndAt: "2026-10-01T10:40:00Z", Press: null}));
        expect(await screen.findByRole("button", {name: "Продовжити"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Завершити зараз"})).toBeNull();
        more();
        expect(screen.getByRole("menuitem", {name: "Оголосити"})).toBeTruthy();
        expect(screen.getByRole("menuitem", {name: "Завершити зараз"})).toBeTruthy();
    });
    const running = () => state({Phase: "open", StartAt: "2026-10-01T09:00:00Z", EndAt: "2026-10-01T18:00:00Z", Press: null});
    it("finishes only after the confirmation, and then no run button is left", async () => {
        mount(running());
        await choose("Завершити зараз");
        expect(screen.getByText("Завершити захід зараз?")).toBeTruthy();
        expect(api.finish).not.toHaveBeenCalled();
        const over = state({Phase: "closed", EndAt: "2026-10-01T10:00:00Z", Press: null});
        api.finish.mockResolvedValue(over);
        api.get.mockResolvedValue(over);
        fireEvent.click(screen.getAllByRole("button", {name: "Завершити зараз"}).find(button => button.closest("dialog"))!);
        await waitFor(() => expect(api.finish).toHaveBeenCalledWith("e1"));
        expect(await screen.findByText("Захід завершено")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Відкрити «Звіт»"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Продовжити"})).toBeNull();
    });
    it("keeps the dialog with the reason when the finish is refused", async () => {
        mount(running());
        await choose("Завершити зараз");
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
    afterEach(() => { waiting.reports = {items: [], total: 0}; });

    it("leads to the schedule before the start", async () => {
        mount(state({Phase: "upcoming", StartMode: 0}));
        expect((await screen.findByRole("link", {name: /почнеться/})).getAttribute("href")).toBe("/manage/schedule");
        expect(screen.queryByText(/^reports/)).toBeNull();
    });
    it("keeps saying who waits after the end", async () => {
        waiting.reports = {items: [{}, {}], total: 2};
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
        expect(screen.getByRole("link", {name: /Зараз на сайті показується банер/}).getAttribute("href")).toBe("/manage/notifications/banners");
        for (const hidden of ["Вимкнений", "Минулий", "Майбутній"]) expect(screen.queryByText(hidden)).toBeNull();
    });

    it("says that tasks need stands the event is not allowed to have", async () => {
        api.config.mockResolvedValue({InfrastructureAllowed: false});
        api.attachments.mockResolvedValue([{Status: 0, Infrastructure: true}, {Status: 0, Infrastructure: false}, {Status: 2, Infrastructure: true}]);
        mount(state());
        const line = await screen.findByRole("link", {name: /Стенди не дозволені.*: 1$/});
        expect(line.getAttribute("href")).toBe("/manage/modules");
    });

    it("is silent when stands are allowed and no banner is on", async () => {
        api.attachments.mockResolvedValue([{Status: 0, Infrastructure: true}]);
        mount(state());
        expect(await screen.findByRole("button", {name: "Почати"})).toBeTruthy();
        expect(document.querySelector(".event-now__issue")).toBeNull();
    });
});
