// @vitest-environment jsdom
import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const server = vi.hoisted(() => ({status: "published", mode: "all_ready", attempts: null as number | null, scoringMode: 0, bonus: undefined as [number, number, number] | undefined, putScoring: vi.fn(), put: vi.fn(), policy: null as {SnapshotMode: "skip" | "required"; MaxActiveLabsPerTeam: number | null; RetentionMinutes: number} | null, gate: null as null | (() => void)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "3f1c2d4e-0000-4000-8000-000000000001", Name: "CTF", Participation: 0, LogoURL: null}, canManage: true})}));
vi.mock("@/api/manage", async original => ({
    ...(await original() as object),
    getManageConfig: async () => ({
        LabPolicy: server.policy, EventID: "3f1c2d4e-0000-4000-8000-000000000001", Participation: 0, Registration: 0, ScoreboardVisibility: 0, ParticipantsVisibility: 0,
        PreviewDescription: "", PreviewPicture: "", MaxTeamSize: 3, MinTeamSize: null, MaxTeams: null, InfrastructureAllowed: true,
        AllowPseudonyms: false, ShowDifficulty: true, HintsDisabled: false, HintChargeMode: "reward", MaxFlagAttempts: server.attempts, MaxChoiceAttempts: 1, TaskRevealMode: server.mode,
    }),
    getManageLifecycle: async () => ({Configured: true, Status: server.status, JoinPolicy: 0}),
    getManageScoring: async () => ({Mode: server.scoringMode, MinPercent: 20, FloorAtPercent: server.scoringMode ? 50 : 0, ForceEventScoring: false, FirstSolveBonus: server.bonus,
        PointsByDifficulty: {elementary: 50, trivial: 75, easy: 100, medium: 200, hard: 300, insane: 500}}),
    putManageScoring: server.putScoring,
    putManageConfig: server.put,
}));
vi.mock("next/navigation", () => ({usePathname: () => "/manage/challenges/settings", useRouter: () => ({push: vi.fn(), replace: vi.fn(), back: vi.fn()})}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));

vi.mock("@/components/ui/EventSelect", () => ({EventSelect: ({value, options, onValueChange, disabled, ariaLabel}: {
    value: string; options: {value: string; label: string}[]; onValueChange: (value: string) => void; disabled: boolean; ariaLabel: string;
}) => <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={event => onValueChange(event.target.value)}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>}));

import {toast} from "react-hot-toast";
import {ChallengeSettings} from "./ChallengeSettings";
import {ManualDraftProvider} from "@/components/event/manage/manualDraft";

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {this.setAttribute("open", "");};
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {this.removeAttribute("open");};
});

function renderPage(withDraftProvider = false) {
    const page = <ChallengeSettings />;
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>{withDraftProvider ? <ManualDraftProvider userID="user-1" eventID="3f1c2d4e-0000-4000-8000-000000000001">{page}</ManualDraftProvider> : page}</QueryClientProvider>);
}

describe("Task display", () => {
    afterEach(() => {cleanup(); Object.assign(server, {status: "published", mode: "all_ready", attempts: null, policy: null}); server.put.mockReset();});

    it("shows the saved mode and switches at once, without waiting for the server", async () => {
        server.put.mockImplementation(() => new Promise(() => undefined));
        renderPage();
        const training = await screen.findByLabelText(/Для кожної команди окремо/) as HTMLInputElement;
        expect((await screen.findByLabelText(/Одночасно для всіх/) as HTMLInputElement).checked).toBe(true);
        fireEvent.click(training);
        const current = screen.getByLabelText(/Для кожної команди окремо/) as HTMLInputElement;
        await waitFor(() => expect((screen.getByLabelText(/Для кожної команди окремо/) as HTMLInputElement).checked).toBe(true));
        expect(current.matches(":disabled")).toBe(false);
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({TaskRevealMode: "as_ready"})));
    });

    it("rolls the choice back and shows a toast when the save fails", async () => {
        server.put.mockRejectedValue(new Error("boom"));
        renderPage();
        fireEvent.click(await screen.findByLabelText(/Для кожної команди окремо/));
        await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
        await waitFor(() => expect((screen.getByLabelText(/Одночасно для всіх/) as HTMLInputElement).checked).toBe(true));
        expect((screen.getByLabelText(/Для кожної команди окремо/) as HTMLInputElement).checked).toBe(false);
    });

    it("is locked with a hint after the event has started", async () => {
        server.status = "started";
        renderPage();
        expect((await screen.findByLabelText(/Для кожної команди окремо/) as HTMLInputElement).matches(":disabled")).toBe(true);
        expect(screen.getByText("Після початку заходу режим показу змінити не можна.")).toBeTruthy();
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
        expect((await screen.findByLabelText(/Для кожної команди окремо/) as HTMLInputElement).matches(":disabled")).toBe(false);
        expect((await field()).value).toBe("5");
    });

    it("saves the limit for choice and matching tasks on its own", async () => {
        server.put.mockImplementation(() => new Promise(() => undefined));
        renderPage();
        const choice = await screen.findByRole("spinbutton", {name: "Максимум спроб для вибору варіантів і відповідностей"}) as HTMLInputElement;
        expect(choice.value).toBe("1");
        fireEvent.change(choice, {target: {value: "3"}});
        fireEvent.blur(choice);
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({MaxChoiceAttempts: 3, MaxFlagAttempts: null})));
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
        const limit = screen.getByLabelText("Максимум активних середовищ команди") as HTMLInputElement;
        fireEvent.change(limit, {target: {value: "7"}}); fireEvent.blur(limit);
        await waitFor(() => {expect(snapshot.value).toBe("required"); expect(limit.value).toBe("7");});
        expect(snapshot.disabled).toBe(false); expect(limit.disabled).toBe(false);
        expect(server.put).toHaveBeenCalledTimes(1);
        await act(async () => {finishes[0]({...server.put.mock.calls[0][1], LabPolicy: {SnapshotMode: "skip", MaxActiveLabsPerTeam: null, RetentionMinutes: 90}});});
        await waitFor(() => expect(server.put).toHaveBeenCalledTimes(2));
        await waitFor(() => {expect(snapshot.value).toBe("required"); expect(limit.value).toBe("7");});
        expect(server.put.mock.calls[1][1]).toMatchObject({LabPolicy: {SnapshotMode: "required", MaxActiveLabsPerTeam: 7, RetentionMinutes: 90}, MaxFlagAttempts: null, ShowDifficulty: true});
        await act(async () => {finishes[1]({...server.put.mock.calls[1][1]});});
    });
    it("offers no retention setting and rolls back a refused policy save with a toast", async () => {
        server.policy = {SnapshotMode: "required", MaxActiveLabsPerTeam: 7, RetentionMinutes: 90};
        server.put.mockRejectedValue(new Error("refused"));
        renderPage();
        const limit = await screen.findByLabelText("Максимум активних середовищ команди") as HTMLInputElement;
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
        await screen.findByRole("spinbutton", {name: "Легка"});
        expect(field("Легка").value).toBe("100");
        fireEvent.change(field("Легка"), {target: {value: "1000"}});
        expect(document.getElementById(field("Легка").getAttribute("aria-describedby")!)?.textContent).toBe("Ціле число від 1 до 999.");
        fireEvent.submit(field("Легка").closest("form")!);
        expect(server.putScoring).not.toHaveBeenCalled();
        fireEvent.change(field("Легка"), {target: {value: "150"}});
        fireEvent.submit(field("Легка").closest("form")!);
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({Mode: 0, MinPercent: 20, PointsByDifficulty: expect.objectContaining({easy: 150, insane: 500})})));
    });

    it("re-reads the cached boards after a new table, so the task list opened next has the new points", async () => {
        server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: 60_000}}});
        const key = ["event-exercise-boards", "3f1c2d4e-0000-4000-8000-000000000001", "a:1"];
        let points = 100;
        const read = vi.fn(async () => points);
        await client.prefetchQuery({queryKey: key, queryFn: read});
        render(<QueryClientProvider client={client}><ChallengeSettings /></QueryClientProvider>);
        await screen.findByRole("spinbutton", {name: "Легка"});
        // Another setting leaves the points alone: nothing is read again.
        fireEvent.click(screen.getByLabelText(/^Динамічне/));
        fireEvent.submit(field("Легка").closest("form")!);
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledTimes(1));
        expect(read).toHaveBeenCalledTimes(1);
        points = 150;
        await waitFor(() => expect(screen.getByRole("button", {name: "Зберегти"})).toHaveProperty("disabled", true));
        fireEvent.change(field("Легка"), {target: {value: "150"}});
        fireEvent.submit(field("Легка").closest("form")!);
        await waitFor(() => expect(client.getQueryData(key)).toBe(150));
        expect(read).toHaveBeenCalledTimes(2);
    });

    it.each(["started", "finished"])("asks once before a change that recomputes the results of a %s event", async status => {
        server.status = status;
        server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        renderPage();
        await screen.findByRole("spinbutton", {name: "Легка"});
        expect(field("Легка").matches(":disabled")).toBe(false);
        fireEvent.change(field("Легка"), {target: {value: "150"}});
        fireEvent.submit(field("Легка").closest("form")!);
        const confirm = screen.getByRole("alertdialog", {name: "Змінити оцінювання?"});
        expect(confirm.textContent).toContain("Бали всіх команд перерахуються.");
        fireEvent.click(within(confirm).getByRole("button", {name: "Скасувати"}));
        expect(server.putScoring).not.toHaveBeenCalled();
        fireEvent.submit(field("Легка").closest("form")!);
        fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", {name: "Змінити"}));
        await waitFor(() => expect(server.putScoring).toHaveBeenCalledTimes(1));
    });

    it("has partial points off and turns them on at once before the start", async () => {
        server.put.mockImplementation(() => new Promise(() => undefined));
        renderPage();
        const partial = await screen.findByRole("switch", {name: "Часткові бали за вибір і відповідність"}) as HTMLInputElement;
        expect(partial.checked).toBe(false);
        expect(screen.getByText("Неправильні позначки віднімають бали; якщо позначити все, балів не буде.")).toBeTruthy();
        fireEvent.click(partial);
        await waitFor(() => expect(partial.checked).toBe(true));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(partial.matches(":disabled")).toBe(false);
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({PartialPoints: true})));
        server.put.mockReset();
    });

    it("asks before turning partial points on in a started event", async () => {
        server.status = "started";
        server.put.mockImplementation(() => new Promise(() => undefined));
        renderPage();
        const partial = await screen.findByRole("switch", {name: "Часткові бали за вибір і відповідність"}) as HTMLInputElement;
        fireEvent.click(partial);
        fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", {name: "Скасувати"}));
        expect(partial.checked).toBe(false);
        expect(server.put).not.toHaveBeenCalled();
        fireEvent.click(partial);
        fireEvent.click(within(screen.getByRole("alertdialog", {name: "Змінити оцінювання?"})).getByRole("button", {name: "Змінити"}));
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({PartialPoints: true})));
        expect(partial.checked).toBe(true);
        server.put.mockReset();
    });

    it("takes the minimum as a percent of the maximum in dynamic scoring", async () => {
        server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        renderPage(); await screen.findByRole("spinbutton", {name: "Легка"});
        fireEvent.click(screen.getByLabelText(/^Динамічне/));
        const min = screen.getByRole("spinbutton", {name: /^Мінімум, % від максимуму/}) as HTMLInputElement;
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
    const save = () => fireEvent.submit(screen.getByRole("switch", {name: "Бонус за перші розвʼязання"}).closest("form")!);

    it("is off until switched on, then offers 10, 5 and 3 percent and saves them", async () => {
        server.bonus = [0, 0, 0]; server.putScoring.mockImplementation(async (_eventID, input) => ({...input, UpdatedAt: ""}));
        renderPage();
        const toggle = await screen.findByRole("switch", {name: "Бонус за перші розвʼязання"});
        expect(screen.queryByRole("spinbutton", {name: /1-ше місце/})).toBeNull();
        fireEvent.click(toggle);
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
