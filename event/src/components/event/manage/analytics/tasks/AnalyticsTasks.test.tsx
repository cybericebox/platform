// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const event = vi.hoisted(() => ({EventID: "01a0d498-32b3-7a38-8355-30cc209f56ab", Participation: 1, LogoURL: null}));
import {ManagerContext} from "@/components/event/manage/managerContext";
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event, canManage: true})}));
vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(window.location.search)}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));


import {AnalyticsTasks} from "./AnalyticsTasks";

afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

const past = new Date(Date.now() - 3_600_000).toISOString();
const future = new Date(Date.now() + 3_600_000).toISOString();

function task(extra: Record<string, unknown> = {}) {
    return {
        ChallengeID: "c1", Name: "Web 1", Difficulty: "easy", Points: 100, ModuleID: "g1", ModuleName: "Web", Attempts: 10, Correct: 4, TeamsTried: 5, TeamsOpened: 6, Solves: 4,
        SolveRate: 0.8, MedianSinceStartSeconds: 600, MedianSinceOpenSeconds: 3900, FirstBloodTeam: "Blue", FirstBloodAt: past, HintsOpened: 2, HintPoints: 20,
        Calibration: {Verdict: "ok", ExpectedMin: 0.55, ExpectedMax: 0.9}, ...extra,
    };
}

const list = {
    Tasks: [
        task(),
        task({ChallengeID: "c2", Name: "Pwn 1", ModuleID: "g2", ModuleName: "Pwn", Difficulty: "hard", SolveRate: 0.9, Solves: 9, TeamsTried: 10, MedianSinceOpenSeconds: null, FirstBloodTeam: "", FirstBloodAt: null, HintsOpened: 0, HintPoints: 0,
            Calibration: {Verdict: "too_easy", ExpectedMin: 0.1, ExpectedMax: 0.45}}),
        task({ChallengeID: "c3", Name: "Rare", Difficulty: "medium", TeamsTried: 1, Solves: 0, SolveRate: 0, Calibration: {Verdict: "insufficient", ExpectedMin: 0.3, ExpectedMax: 0.7}}),
    ],
    Modules: [
        {ModuleID: "g1", ModuleName: "Web", Tasks: 2, Attempts: 20, TeamsTried: 6, Solves: 4, SolveRate: 0.67},
        {ModuleID: "g2", ModuleName: "Pwn", Tasks: 1, Attempts: 5, TeamsTried: 10, Solves: 9, SolveRate: 0.9},
    ],
    Period: {From: past, To: future},
};

const detail = {
    Task: task(),
    Series: [{At: past, Attempts: 3, Correct: 1, Solves: 1, Opens: 2}],
    FailedTeams: [{TeamID: "t9", TeamName: "Red", Attempts: 7, LastAttemptAt: past, HintsOpened: 1}],
    HintEffect: {With: {Teams: 2, Solved: 1, SolveRate: 0.5, MedianSeconds: 300}, Without: {Teams: 3, Solved: 3, SolveRate: 1, MedianSeconds: 1500}},
    Period: {From: past, To: future}, RefreshedAt: null, Final: false,
};

const noChoices = {Type: "", Variants: [], Period: list.Period};

function mockApi({answers, choices = noChoices}: {answers: boolean; choices?: unknown}) {
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        const reply = (data: unknown) => new Response(JSON.stringify({Status: {Code: 0}, Data: data}), {status: 200});
        if (url.endsWith("/analytics/access")) return reply({Sections: true, Sensitive: answers, Answers: answers});
        if (url.includes("/choices")) return reply(choices);
        if (url.includes("/wrong-answers")) return reply({Answers: [{Answer: "ICE{wrong}", Attempts: 5, Teams: 3, LastAt: past}], Period: list.Period});
        if (url.includes("/analytics/tasks/c1")) return reply(detail);
        return reply(list);
    }) as typeof fetch;
    return calls;
}

function renderTasks() {
    return render(<ManagerContext.Provider value={{event: event as never, canManage: true, canExport: true}}><QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><AnalyticsTasks /></QueryClientProvider></ManagerContext.Provider>);
}

const open = async (name: string) => {
    fireEvent.click((await screen.findAllByRole("button", {name}))[0]);
    return screen.findByRole("complementary", {name});
};
const names = () => within(screen.getAllByRole("table")[0]).getAllByRole("row").slice(1).map(row => row.querySelector(".event-analytics-tasks__name > span")?.textContent);

describe("Tasks", () => {
    it("lists the tasks, the ones tried and barely solved first", async () => {
        mockApi({answers: false});
        renderTasks();
        await screen.findByText("Pwn 1");
        expect(names()).toEqual(["Rare", "Web 1", "Pwn 1"]);
        expect(screen.getByText("4 з 5 команд")).toBeTruthy();
        expect(screen.getByText("0 з 1 команди")).toBeTruthy();
    });

    it("speaks of participants, not teams, in an individual event", async () => {
        event.Participation = 0;
        mockApi({answers: true});
        renderTasks();
        await screen.findByText("Pwn 1");
        const panel = await open("Web 1");
        await within(panel).findByText("5 разів · 3 учасники");
        expect(panel.textContent?.toLocaleLowerCase("uk")).not.toMatch(/команд/);
        event.Participation = 1;
    });

    it("narrows the list by the search and says so when nothing is left", async () => {
        mockApi({answers: false});
        renderTasks();
        await screen.findByText("Pwn 1");
        fireEvent.change(screen.getByRole("searchbox", {name: "Пошук завдання"}), {target: {value: "zzz"}});
        expect(await screen.findByText("Завдань не знайдено")).toBeTruthy();
    });

    it("opens the block of a task without asking for answers when the person may not read them", async () => {
        const calls = mockApi({answers: false});
        renderTasks();
        const panel = await open("Web 1");
        expect(await within(panel).findByText("Red")).toBeTruthy();
        expect(within(panel).getByText("Blue")).toBeTruthy();
        expect(within(panel).getByText("Застрягли · 1 команда")).toBeTruthy();
        expect(within(panel).getByText("Підказку відкрили команди: 2, з них розвʼязали: 1, медіана від підказки до розвʼязання: 5 хв")).toBeTruthy();
        expect(within(panel).queryByText("Часті неправильні відповіді")).toBeNull();
        await waitFor(() => expect(calls.some(url => url.endsWith("/analytics/access"))).toBe(true));
        expect(calls.some(url => url.includes("/wrong-answers") || url.includes("/choices"))).toBe(false);
    });

    it("keeps a wrong answer behind its eye", async () => {
        mockApi({answers: true});
        renderTasks();
        const panel = await open("Web 1");
        const eye = await within(panel).findByRole("button", {name: "Показати відповідь"});
        expect(within(panel).queryByText("ICE{wrong}")).toBeNull();
        fireEvent.click(eye);
        expect(within(panel).getByText("ICE{wrong}")).toBeTruthy();
    });

    it("shows what was chosen in a choice task only when asked", async () => {
        const variant = {VariantIndex: 0, Teams: 3, Pairs: [], Options: [{ID: "o", Text: "Option A", Teams: 2, Correct: true}, {ID: "x", Text: "Option B", Teams: 1, Correct: false}]};
        mockApi({answers: true, choices: {Type: "one", Variants: [variant], Period: list.Period}});
        renderTasks();
        const panel = await open("Web 1");
        const show = await within(panel).findByRole("button", {name: "Показати вибір"});
        expect(within(panel).queryByText("Option A")).toBeNull();
        fireEvent.click(show);
        expect(within(panel).getByText("Option A")).toBeTruthy();
    });

    it("shows a load error inside the table block", async () => {
        globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({Status: {Code: 1}}), {status: 500})) as typeof fetch;
        renderTasks();
        expect((await screen.findAllByText("Не вдалося завантажити аналітику завдань")).length).toBeGreaterThan(0);
    });
});
