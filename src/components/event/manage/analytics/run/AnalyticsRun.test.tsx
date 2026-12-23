// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const event = vi.hoisted(() => ({EventID: "01a0d498-32b3-7a38-8355-30cc209f56ab", Participation: 1, LogoURL: null, StartTime: ""}));
vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(window.location.search)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event, canManage: true})}));
vi.mock("echarts-for-react", () => ({default: ({option}: {option: {series: unknown[]}}) => <div data-testid="chart" data-series={option.series.length} />}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));

import {AnalyticsRun, feedText} from "./AnalyticsRun";

afterEach(() => { cleanup(); event.Participation = 1; window.history.replaceState(null, "", "/"); });

const past = new Date(Date.now() - 3_600_000).toISOString();
const future = new Date(Date.now() + 3_600_000).toISOString();
const period = {From: past, To: future};
const blue = "0190c6a4-0000-7000-8000-000000000001", red = "0190c6a4-0000-7000-8000-000000000002";

const overview = (extra: Record<string, unknown> = {}) => ({
    Participants: {Registered: 12, Approved: 10, Pending: 1, Invited: 2, Active: 4}, Teams: {Total: 5, Admitted: 3, Incomplete: 2},
    Attempts: 40, Correct: 10, Solves: 6, HintsOpened: 2, HintPoints: 30, Stands: {Creating: 0, Ready: 3, Failed: 1}, Series: [],
    Feed: [
        {Kind: "first_blood", At: past, TeamID: blue, TeamName: "Blue", ChallengeName: "Web 1", Detail: ""},
        {Kind: "stand_failed", At: past, TeamID: red, TeamName: "Red", ChallengeName: "", Detail: "no capacity"},
    ],
    Markers: {StartAt: past, FreezeAt: null, FinishAt: future}, Period: period, RefreshedAt: null, Final: false, ...extra,
});
const team = (id: string, name: string, points: number) => ({TeamID: id, Name: name, Points: points, Solved: 1, Rank: 1, Hidden: false, Admitted: true, Selected: true});
const scores = {Teams: [team(blue, "Blue", 100), {...team(red, "Red", 50), Selected: false}], Series: [{TeamID: blue, Name: "Blue", Points: [{At: past, Score: 0}, {At: past, Score: 100}]}], Period: period};
const matrix = {
    Tasks: [{ChallengeID: "c1", Name: "Web 1", ModuleName: "Web"}, {ChallengeID: "c2", Name: "Pwn 1", ModuleName: ""}],
    Teams: [{TeamID: blue, Name: "Blue", Points: 100, Solved: 1}, {TeamID: red, Name: "Red", Points: 50, Solved: 0}],
    Cells: [{TeamID: blue, ChallengeID: "c1", Attempts: 2, SolvedAt: past}, {TeamID: red, ChallengeID: "c1", Attempts: 3, SolvedAt: null}], Period: period,
};
const inactive = {Minutes: 30, AsOf: new Date().toISOString(), Running: true, Teams: [{TeamID: red, Name: "Red", LastActivityAt: null, IdleMinutes: 90, Points: 50}]};

function mockApi(body: unknown = overview(), status = 200) {
    const calls: string[] = [];
    // The page decides its phase from the event itself.
    event.StartTime = (body as {Markers?: {StartAt: string}} | null)?.Markers?.StartAt ?? past;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        const reply = (data: unknown) => new Response(JSON.stringify({Status: {Code: 0}, Data: data}), {status: 200});
        if (url.includes("/progress/scores")) return reply(scores);
        if (url.includes("/progress/matrix")) return reply(matrix);
        if (url.includes("/progress/inactive")) return reply(inactive);
        if (url.includes("/analytics/overview") && status === 200) return reply(body);
        return new Response(JSON.stringify({Status: {Code: 1}}), {status: url.includes("/analytics/overview") ? status : 404});
    }) as typeof fetch;
    return calls;
}

function renderRun() {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><AnalyticsRun /></QueryClientProvider>);
}

describe("Event progress", () => {
    it("shows the tiles, the matrix, the idle teams, the score and the feed, without activity charts", async () => {
        const calls = mockApi();
        renderRun();
        const stats = await screen.findByRole("region", {name: "Ключові числа"});
        expect(within(stats).getByText("Правильних: 10 (25%)")).toBeTruthy();
        const matrixBlock = screen.getByRole("region", {name: "Команди й завдання"});
        expect(await within(matrixBlock).findByRole("img", {name: "Спроб: 3, без розвʼязання"})).toBeTruthy();
        expect(await within(screen.getByRole("region", {name: "Неактивні команди"})).findByText("1 год 30 хв")).toBeTruthy();
        await waitFor(() => expect(screen.getAllByTestId("chart")).toHaveLength(1));
        const feed = screen.getByRole("region", {name: "Стрічка активності"});
        expect(within(feed).getByText("«Blue» — криголам у «Web 1»")).toBeTruthy();
        // A failed stand belongs to «Зараз», where it can be rebuilt.
        expect(within(feed).queryByText(/не запустився/)).toBeNull();
        expect(calls.some(url => url.includes("/progress/scores?top=10"))).toBe(true);
        expect(calls.some(url => url.includes("heatmap"))).toBe(false);
    });

    it("narrows the matrix, the idle list and the score to the team and task of the address, and keeps them in the links", async () => {
        const task = "0190c6a4-0000-7000-8000-0000000000c1";
        window.history.replaceState(null, "", `/manage/analytics?team=${blue}&task=${task}`);
        const calls = mockApi();
        renderRun();
        const matrixBlock = await screen.findByRole("region", {name: "Команди й завдання"});
        expect(await within(matrixBlock).findByText("Blue")).toBeTruthy();
        expect(within(matrixBlock).queryByText("Red")).toBeNull();
        expect(within(matrixBlock).queryByRole("columnheader", {name: "Web 1"})).toBeNull();
        expect(await within(screen.getByRole("region", {name: "Неактивні команди"})).findByText("Немає команд без дій довше за 30 хв.")).toBeTruthy();
        await waitFor(() => expect(calls.some(url => url.includes(`/progress/scores?top=0&teams=${blue}`))).toBe(true));
        expect(screen.queryByRole("button", {name: "Додати команду"})).toBeNull();
        const link = within(screen.getByRole("region", {name: "Ключові числа"})).getAllByRole("link").find(item => item.getAttribute("href")?.startsWith("/manage/analytics/tasks"))!;
        expect(link.getAttribute("href")).toBe(`/manage/analytics/tasks?team=${blue}&task=${task}`);
    });

    it("adds a chosen team to the chart and removes it again", async () => {
        const calls = mockApi();
        renderRun();
        const block = await screen.findByRole("region", {name: "Динаміка балів"});
        await waitFor(() => expect(within(block).getByRole("button", {name: "Додати команду"}).hasAttribute("disabled")).toBe(false));
        fireEvent.pointerDown(within(block).getByRole("button", {name: "Додати команду"}), {button: 0, ctrlKey: false});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "Red"}));
        await waitFor(() => expect(calls.some(url => url.includes(`teams=${red}`))).toBe(true));
        fireEvent.click(within(block).getByRole("button", {name: "Прибрати Red"}));
        expect(within(block).queryByRole("button", {name: "Прибрати Red"})).toBeNull();
    });

    it("speaks of participants, not teams, in an individual event", async () => {
        event.Participation = 0;
        mockApi(overview({Stands: {Creating: 0, Ready: 0, Failed: 0}, Feed: []}));
        const {container} = renderRun();
        const matrixBlock = await screen.findByRole("region", {name: "Учасники й завдання"});
        await within(matrixBlock).findByText("Blue");
        expect(screen.getByRole("region", {name: "Неактивні учасники"})).toBeTruthy();
        await waitFor(() => expect(screen.getByRole("button", {name: "Додати учасника"})).toBeTruthy());
        expect(container.textContent).not.toMatch(/команд/i);
    });

    it("shows only the registration tiles before the start", async () => {
        mockApi(overview({Markers: {StartAt: future, FreezeAt: null, FinishAt: null}, Feed: []}));
        renderRun();
        const registration = await screen.findByRole("region", {name: "Реєстрація"});
        expect(within(registration).getByText("Очікують рішення")).toBeTruthy();
        expect(screen.queryByRole("table")).toBeNull();
        expect(screen.queryByTestId("chart")).toBeNull();
    });

    it("shows a load error with a retry instead of a half page", async () => {
        mockApi(null, 500);
        renderRun();
        expect(await screen.findByText("Не вдалося завантажити огляд")).toBeTruthy();
        expect(screen.getAllByRole("button", {name: "Спробувати ще раз"})).toHaveLength(1);
    });

    it("names a new participant without the word team", () => {
        const item = {Kind: "team_created" as const, At: past, TeamID: blue, TeamName: "Olena", ChallengeName: "", Detail: ""};
        expect(feedText(item, false)).toBe("Новий учасник «Olena»");
        expect(feedText(item)).toBe("Нова команда «Olena»");
    });
});

// The strip is there while loading too; wait for its text, then take it.
async function strip(text: string) {
    await screen.findByText(text);
    return screen.getByRole("region", {name: "Стан заходу"});
}

describe("Event progress: status strip", () => {
    it("counts down to the start and shows the registration progress", async () => {
        mockApi(overview({Markers: {StartAt: future, FreezeAt: null, FinishAt: null}, Series: [], Feed: []}));
        renderRun();
        const bar = await strip("До старту");
        expect(within(bar).getByText("До старту")).toBeTruthy();
        expect(within(bar).getByText("До початку")).toBeTruthy();
        expect(within(bar).getByText("Затверджено 10 із 12")).toBeTruthy();
        expect(within(bar).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("83");
    });

    it("shows the elapsed and remaining time with a progress bar while running", async () => {
        mockApi(overview());
        renderRun();
        const bar = await strip("Захід триває");
        expect(within(bar).getByText("Захід триває")).toBeTruthy();
        expect(within(bar).getByText("1 год")).toBeTruthy();
        expect(within(bar).getByText("Залишилось")).toBeTruthy();
        expect(within(bar).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
    });

    it("says 'Finished' with the duration after the finish, and keeps the manual refresh", async () => {
        const start = new Date(Date.now() - 5 * 3_600_000).toISOString();
        const finish = new Date(Date.now() - 3_600_000).toISOString();
        mockApi(overview({Final: true, Markers: {StartAt: start, FreezeAt: null, FinishAt: finish}}));
        renderRun();
        const bar = await strip("Завершено");
        expect(within(bar).getByText("Завершено")).toBeTruthy();
        expect(within(bar).getByText("Тривалість")).toBeTruthy();
        expect(within(bar).getByText("4 год")).toBeTruthy();
        expect(within(bar).queryByRole("progressbar")).toBeNull();
        expect(screen.getByRole("button", {name: /Оновити/})).toBeTruthy();
    });
});

describe("feed wording", () => {
    it("writes one line per kind", () => {
        const base = {At: past, TeamID: null, TeamName: "Blue", ChallengeName: "Web 1", Detail: ""};
        expect(feedText({...base, Kind: "team_created"})).toBe("Нова команда «Blue»");
        expect(feedText({...base, Kind: "freeze_started"})).toBe("Таблицю результатів заморожено");
    });
});
