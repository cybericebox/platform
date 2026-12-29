// @vitest-environment jsdom
import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const server = vi.hoisted(() => ({status: "published", mode: "all_ready", attempts: null as number | null, scoringMode: 0, bonus: undefined as [number, number, number] | undefined, putScoring: vi.fn(), put: vi.fn(), stands: true, policy: null as {SnapshotMode: "skip" | "required"; MaxActiveLabsPerTeam: number | null; RetentionMinutes: number} | null, gate: null as null | (() => void), parts: [] as {ClosesAt: string | null}[], finishAt: null as string | null}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "3f1c2d4e-0000-4000-8000-000000000001", Name: "CTF", Participation: 0, LogoURL: null}, canManage: true})}));
vi.mock("@/api/manage", async original => ({
    ...(await original() as object),
    getManageConfig: async () => ({
        LabPolicy: server.policy, EventID: "3f1c2d4e-0000-4000-8000-000000000001", Participation: 0, Registration: 0, ScoreboardVisibility: 0, ParticipantsVisibility: 0,
        PreviewDescription: "", PreviewPicture: "", MaxTeamSize: 3, MinTeamSize: null, MaxTeams: null, InfrastructureAllowed: server.stands,
        AllowPseudonyms: false, ShowDifficulty: true, ShowTags: false, HintChargeMode: "reward", MaxFlagAttempts: server.attempts, TaskRevealMode: server.mode,
    }),
    getManageLifecycle: async () => ({Configured: true, Status: server.status, JoinPolicy: 0, FinishAt: server.finishAt}),
    getManageScoring: async () => ({Mode: server.scoringMode, MinPercent: 20, FloorAtPercent: server.scoringMode ? 50 : 0, ForceEventScoring: false, FirstSolveBonus: server.bonus,
        PointsByDifficulty: {elementary: 50, easy: 100, medium: 200, hard: 300, expert: 500}}),
    putManageScoring: server.putScoring,
    putManageConfig: server.put,
}));
vi.mock("@/api/manageStages", async original => ({...(await original() as object), getManageStages: async () => server.parts}));
vi.mock("next/navigation", () => ({usePathname: () => "/manage/challenges/settings", useRouter: () => ({push: vi.fn(), replace: vi.fn(), back: vi.fn()})}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));

vi.mock("@/components/ui/EventSelect", () => ({EventSelect: ({value, options, onValueChange, disabled, ariaLabel}: {
    value: string; options: {value: string; label: string}[]; onValueChange: (value: string) => void; disabled: boolean; ariaLabel: string;
}) => <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={event => onValueChange(event.target.value)}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>}));

import {toast} from "react-hot-toast";
import {ManageApiError} from "@/api/manage";
import {ChallengeSettings} from "./ChallengeSettings";
import {ManualDraftProvider} from "@/components/event/manage/manualDraft";

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {this.setAttribute("open", "");};
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {this.removeAttribute("open");};
});

// The points table is folded into one line: a press on it opens the fields.
async function openTable() {
    fireEvent.click(await screen.findByRole("button", {name: /за складністю/}));
    return screen.getByRole("spinbutton", {name: "Легке"});
}

// The scoring is saved by its own button.
const press = () => fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));

function renderPage(withDraftProvider = false) {
    const page = <ChallengeSettings />;
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>{withDraftProvider ? <ManualDraftProvider userID="user-1" eventID="3f1c2d4e-0000-4000-8000-000000000001">{page}</ManualDraftProvider> : page}</QueryClientProvider>);
}

describe("Task display", () => {
    afterEach(() => {cleanup(); Object.assign(server, {status: "published", mode: "all_ready", attempts: null, stands: true, policy: null}); server.put.mockReset();});

    it("shows the saved mode and switches at once, without waiting for the server", async () => {
        server.put.mockImplementation(() => new Promise(() => undefined));
        renderPage();
        const training = await screen.findByRole("radio", {name: /Для кожної команди окремо/}) as HTMLInputElement;
        expect((await screen.findByLabelText(/Одночасно для всіх/) as HTMLInputElement).checked).toBe(true);
        fireEvent.click(training);
        const current = screen.getByRole("radio", {name: /Для кожної команди окремо/, hidden: true}) as HTMLInputElement;
        await waitFor(() => expect((screen.getByRole("radio", {name: /Для кожної команди окремо/, hidden: true}) as HTMLInputElement).checked).toBe(true));
        expect(current.matches(":disabled")).toBe(false);
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({TaskRevealMode: "as_ready"})));
    });

    it("folds the points table into one line that opens on a press and folds again", async () => {
        renderPage();
        expect(screen.queryByRole("spinbutton", {name: "Легке"})).toBeNull();
        await openTable();
        fireEvent.click(screen.getByRole("button", {name: "Згорнути"}));
        expect(screen.queryByRole("spinbutton", {name: "Легке"})).toBeNull();
    });

    it("shows no stand setting for an event that may not use stands", async () => {
        server.stands = false;
        server.policy = {SnapshotMode: "skip", MaxActiveLabsPerTeam: 3, RetentionMinutes: 0};
        renderPage();
        expect(await screen.findByRole("heading", {name: "Підказки"})).toBeTruthy();
        expect(screen.queryByRole("heading", {name: "Стенди"})).toBeNull();
        expect(screen.queryByLabelText(/Одночасно для всіх/)).toBeNull();
    });

    it("rolls the choice back and shows a toast when the save fails", async () => {
        server.put.mockRejectedValue(new Error("boom"));
        renderPage();
        fireEvent.click(await screen.findByRole("radio", {name: /Для кожної команди окремо/}));
        await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
        await waitFor(() => expect((screen.getByLabelText(/Одночасно для всіх/) as HTMLInputElement).checked).toBe(true));
        expect((screen.getByRole("radio", {name: /Для кожної команди окремо/, hidden: true}) as HTMLInputElement).checked).toBe(false);
    });

    it("is locked with a hint after the event has started", async () => {
        server.status = "started";
        renderPage();
        expect((await screen.findByRole("radio", {name: /Для кожної команди окремо/}) as HTMLInputElement).matches(":disabled")).toBe(true);
        expect(screen.queryByRole("status")).toBeNull();
        const help = screen.getByRole("button", {name: /Коли відкривати завдання зі стендом/});
        expect(document.getElementById(help.getAttribute("aria-describedby")!)?.textContent).toContain("Після початку заходу режим показу змінити не можна.");
    });
});

describe("Attempts", () => {
    afterEach(() => {cleanup(); Object.assign(server, {status: "published", mode: "all_ready", attempts: null, policy: null}); server.put.mockReset();});
    const field = async () => await screen.findByRole("spinbutton", {name: "Максимум невдалих спроб на завдання"}) as HTMLInputElement;

    it("shows the saved limit and an empty field when unlimited", async () => {
        server.attempts = 4;
        renderPage();
        expect((await field()).value).toBe("4");
    });

    it("saves a typed limit at once without disabling anything, and sends it with the rest of the config", async () => {
        server.put.mockImplementation(() => new Promise(() => undefined));
        renderPage();
        const input = await field();
        expect(input.value).toBe("");
        fireEvent.change(input, {target: {value: "5"}});
        fireEvent.blur(input);
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({MaxFlagAttempts: 5, TaskRevealMode: "all_ready"})));
        expect(input.disabled).toBe(false);
        expect((await screen.findByRole("radio", {name: /Для кожної команди окремо/}) as HTMLInputElement).matches(":disabled")).toBe(false);
        expect((await field()).value).toBe("5");
    });

    it("clears the limit with an empty field and refuses a value out of range", async () => {
        server.attempts = 4;
        server.put.mockImplementation(() => new Promise(() => undefined));
        renderPage();
        const input = await field();
        fireEvent.change(input, {target: {value: "1001"}});
        fireEvent.blur(input);
        expect(server.put).not.toHaveBeenCalled();
        expect(screen.getByText(/від 1 до 1000/)).toBeTruthy();
        fireEvent.change(input, {target: {value: ""}});
        fireEvent.blur(input);
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({MaxFlagAttempts: null})));
    });
});


describe("lifecycle policy optimistic save queue", () => {
    beforeEach(() => {vi.mocked(toast.error).mockClear();});
    afterEach(() => {cleanup(); server.policy = null; server.put.mockReset(); vi.mocked(toast.error).mockClear();});
    it("hides only the missing legacy policy section", async () => {
        renderPage(); await screen.findByText("Спроби");
        expect(screen.queryByLabelText("Знімок перед зупинкою")).toBeNull();
        expect(screen.getByLabelText("Максимум невдалих спроб на завдання")).toBeTruthy();
    });
    it("serializes snapshot and active-limit changes, leaves controls enabled and ignores an older reply", async () => {
        server.policy = {SnapshotMode: "skip", MaxActiveLabsPerTeam: null, RetentionMinutes: 90};
        const finishes: ((value: unknown) => void)[] = [];
        server.put.mockImplementation(() => new Promise(resolve => {finishes.push(resolve);}));
        renderPage();
        const snapshot = await screen.findByLabelText("Знімок перед зупинкою") as HTMLSelectElement;
        fireEvent.change(snapshot, {target: {value: "required"}});
        await waitFor(() => expect(server.put).toHaveBeenCalledTimes(1));
        const limit = screen.getByLabelText("Одночасно стендів на команду") as HTMLInputElement;
        fireEvent.change(limit, {target: {value: "7"}}); fireEvent.blur(limit);
        await waitFor(() => {expect(snapshot.value).toBe("required"); expect(limit.value).toBe("7");});
        expect(snapshot.disabled).toBe(false); expect(limit.disabled).toBe(false);
        expect(server.put).toHaveBeenCalledTimes(1);
        await act(async () => {finishes[0]({...server.put.mock.calls[0][1], LabPolicy: {SnapshotMode: "skip", MaxActiveLabsPerTeam: null, RetentionMinutes: 90}});});
        await waitFor(() => expect(server.put).toHaveBeenCalledTimes(2));
        await waitFor(() => {expect(snapshot.value).toBe("required"); expect(limit.value).toBe("7");});
        expect(server.put.mock.calls[1][1]).toMatchObject({LabPolicy: {SnapshotMode: "required", MaxActiveLabsPerTeam: 7, RetentionMinutes: 90}, MaxFlagAttempts: null, ShowDifficulty: true, ShowTags: false});
        await act(async () => {finishes[1]({...server.put.mock.calls[1][1]});});
    });
    it("offers no retention setting and rolls back a refused policy save with a toast", async () => {
        server.policy = {SnapshotMode: "required", MaxActiveLabsPerTeam: 7, RetentionMinutes: 90};
        server.put.mockRejectedValue(new Error("refused"));
        renderPage();
        const limit = await screen.findByLabelText("Одночасно стендів на команду") as HTMLInputElement;
        expect(screen.queryByLabelText("Зберігати зупинене середовище (хвилини)")).toBeNull();
        fireEvent.change(limit, {target: {value: "3"}}); fireEvent.keyDown(limit, {key: "Enter"});
        await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
        expect(server.put.mock.calls[0][1].LabPolicy).toEqual({SnapshotMode: "required", MaxActiveLabsPerTeam: 3, RetentionMinutes: 90});
        await waitFor(() => expect(limit.value).toBe("7"));
    });
});

describe("points table", () => {
    afterEach(() => {cleanup(); sessionStorage.clear(); server.status = "published"; server.scoringMode = 0; server.putScoring.mockReset();});
    const field = (name: string) => screen.getByRole("spinbutton", {name}) as HTMLInputElement;

    it("shows the saved table, validates each field and saves it with the mode", async () => {
        server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        renderPage();
        await openTable();
        expect(field("Легке").value).toBe("100");
        fireEvent.change(field("Легке"), {target: {value: "1000"}});
        expect(document.getElementById(field("Легке").getAttribute("aria-describedby")!)?.textContent).toBe("Ціле число від 1 до 999.");
        fireEvent.submit(field("Легке").closest("form")!);
        expect(server.putScoring).not.toHaveBeenCalled();
        fireEvent.change(field("Легке"), {target: {value: "150"}});
        fireEvent.submit(field("Легке").closest("form")!);
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({Mode: 0, MinPercent: 20, PointsByDifficulty: expect.objectContaining({easy: 150, expert: 500})})));
    });

    it("re-reads the cached boards after a new table, so the task list opened next has the new points", async () => {
        server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: 60_000}}});
        const key = ["event-exercise-boards", "3f1c2d4e-0000-4000-8000-000000000001", "a:1"];
        let points = 100;
        const read = vi.fn(async () => points);
        await client.prefetchQuery({queryKey: key, queryFn: read});
        render(<QueryClientProvider client={client}><ChallengeSettings /></QueryClientProvider>);
        await openTable();
        // Another setting leaves the points alone: nothing is read again.
        fireEvent.click(screen.getByLabelText(/^Динамічні/));
        press();
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledTimes(1));
        expect(read).toHaveBeenCalledTimes(1);
        points = 150;
        await waitFor(() => expect(screen.queryByRole("button", {name: "Зберегти"})).toBeNull());
        fireEvent.change(field("Легке"), {target: {value: "150"}});
        fireEvent.submit(field("Легке").closest("form")!);
        await waitFor(() => expect(client.getQueryData(key)).toBe(150));
        expect(read).toHaveBeenCalledTimes(2);
    });

    it.each(["started", "finished"])("asks once before a change that recomputes the results of a %s event", async status => {
        server.status = status;
        server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        renderPage();
        await openTable();
        expect(field("Легке").matches(":disabled")).toBe(false);
        fireEvent.change(field("Легке"), {target: {value: "150"}});
        fireEvent.submit(field("Легке").closest("form")!);
        const confirm = screen.getByRole("alertdialog", {name: "Змінити оцінювання?"});
        expect(confirm.textContent).toContain("Бали всіх команд перерахуються.");
        fireEvent.click(within(confirm).getByRole("button", {name: "Скасувати"}));
        expect(server.putScoring).not.toHaveBeenCalled();
        // Not confirmed: the typed value stays, to be saved or given up.
        expect(field("Легке").value).toBe("150");
        fireEvent.click(screen.getByRole("button", {name: "Скасувати"}));
        expect(field("Легке").value).toBe("100");
        fireEvent.change(field("Легке"), {target: {value: "150"}});
        press();
        fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", {name: "Змінити"}));
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledTimes(1));
    });

    it("takes the minimum as a percent of the maximum in dynamic scoring", async () => {
        server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        renderPage(); await openTable();
        // The choice is saved by the button of the scoring.
        fireEvent.click(screen.getByLabelText(/^Динамічні/));
        press();
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledTimes(1));
        server.putScoring.mockClear();
        const min = screen.getByRole("spinbutton", {name: /^Мінімум, %/}) as HTMLInputElement;
        expect(min.value).toBe("20");
        fireEvent.change(min, {target: {value: "101"}});
        fireEvent.submit(min.closest("form")!);
        expect(server.putScoring).not.toHaveBeenCalled();
        fireEvent.change(min, {target: {value: "30"}});
        fireEvent.submit(min.closest("form")!);
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({Mode: 1, MinPercent: 30, FloorAtPercent: 50})));
    });
});

describe("bonus for the first solves", () => {
    afterEach(() => {cleanup(); server.bonus = undefined; server.scoringMode = 0; server.putScoring.mockReset();});
    const save = () => fireEvent.submit(screen.getByRole("form", {name: "Бонус за перші розвʼязання"}));

    it("is off until switched on, then offers 10, 5 and 3 percent and saves them", async () => {
        server.bonus = [0, 0, 0]; server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        renderPage();
        const toggle = await screen.findByRole("switch", {name: "Бонус за перші розвʼязання"});
        expect(screen.queryByRole("spinbutton", {name: /1-ше місце/})).toBeNull();
        fireEvent.click(toggle);
        press();
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledTimes(1));
        server.putScoring.mockClear();
        expect(["1-ше", "2-ге", "3-тє"].map(place => (screen.getByRole("spinbutton", {name: new RegExp(`${place} місце`)}) as HTMLInputElement).value)).toEqual(["10", "5", "3"]);
        const first = screen.getByRole("spinbutton", {name: /1-ше місце/});
        fireEvent.change(first, {target: {value: "101"}});
        expect(document.getElementById(first.getAttribute("aria-describedby")!)?.textContent).toBe("Від 0 до 100.");
        save(); expect(server.putScoring).not.toHaveBeenCalled();
        fireEvent.change(first, {target: {value: "20"}});
        save();
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({FirstSolveBonus: [20, 5, 3]})));
    });

    it("sends zeros when switched off and is not offered in scoring by order", async () => {
        server.bonus = [15, 0, 0]; server.scoringMode = 1; server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        renderPage();
        const toggle = await screen.findByRole("switch", {name: "Бонус за перші розвʼязання"});
        expect((screen.getByRole("spinbutton", {name: /1-ше місце/}) as HTMLInputElement).value).toBe("15");
        fireEvent.click(toggle);
        save();
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({FirstSolveBonus: [0, 0, 0]})));
        fireEvent.change(screen.getByRole("combobox"), {target: {value: "2"}});
        expect(screen.queryByRole("switch", {name: "Бонус за перші розвʼязання"})).toBeNull();
    });
});

describe("time scoring without an end of the last part", () => {
    afterEach(() => {cleanup(); sessionStorage.clear(); server.parts = []; server.finishAt = null; server.scoringMode = 0; server.putScoring.mockReset();});

    it("says so under the list with the way to the schedule and sends nothing", async () => {
        // The event closes on a day, but its last part has no end.
        server.scoringMode = 1; server.finishAt = "2027-01-01T00:00:00Z"; server.parts = [{ClosesAt: null}];
        renderPage();
        const way = await screen.findByRole("combobox", {name: "Спосіб зменшення"}) as HTMLSelectElement;
        fireEvent.change(way, {target: {value: "3"}});
        expect(way.value).toBe("3");
        expect(screen.getByRole("alert").textContent).toContain("Потрібен час завершення останньої частини");
        expect(screen.getByRole("link", {name: "Вказати в розкладі"}).getAttribute("href")).toBe("/manage/schedule");
        expect(screen.getByText("Що ближче до кінця, то менше балів")).toBeTruthy();
        expect(server.putScoring).not.toHaveBeenCalled();
        fireEvent.change(way, {target: {value: "2"}});
        press();
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({Mode: 2})));
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says at the field what the server refused when the schedule changed meanwhile", async () => {
        server.scoringMode = 1; server.finishAt = "2027-01-01T00:00:00Z"; server.parts = [{ClosesAt: "2027-01-01T00:00:00Z"}];
        server.putScoring.mockImplementation(async () => {server.parts = [{ClosesAt: null}]; throw new ManageApiError(400, 21172);});
        renderPage();
        fireEvent.change(await screen.findByRole("combobox", {name: "Спосіб зменшення"}), {target: {value: "3"}});
        press();
        expect((await screen.findByRole("alert")).textContent).toContain("Потрібен час завершення останньої частини");
    });

    it("sends the choice once the last part ends", async () => {
        server.scoringMode = 1; server.finishAt = "2027-01-01T00:00:00Z"; server.parts = [{ClosesAt: "2027-01-01T00:00:00Z"}];
        server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        renderPage();
        fireEvent.change(await screen.findByRole("combobox", {name: "Спосіб зменшення"}), {target: {value: "3"}});
        press();
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({Mode: 3})));
    });
});
