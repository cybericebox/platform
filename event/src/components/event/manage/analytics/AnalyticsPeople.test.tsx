// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const event = vi.hoisted(() => ({EventID: "01a0d498-32b3-7a38-8355-30cc209f56ab", Participation: 1, LogoURL: null}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event, canManage: true})}));
vi.mock("echarts-for-react", () => ({default: ({option}: {option: {series: {data: unknown[]}[]}}) => <div data-testid="chart" data-points={option.series[0].data.length} />}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));

import {filterDropOff, ParticipantsSections} from "./AnalyticsParticipants";
import {funnelRows} from "./peopleModel";
import {RegistrationAnswers, useRegistrationAnswers} from "./RegistrationAnswers";

afterEach(() => { cleanup(); event.Participation = 1; });

function participants(extra: Record<string, unknown> = {}) {
    return {
        TeamMode: true,
        Funnel: [
            {Stage: "invited", Count: 4}, {Stage: "registered", Count: 20}, {Stage: "approved", Count: 18},
            {Stage: "in_team", Count: 15}, {Stage: "attempted", Count: 9}, {Stage: "solved", Count: 3},
        ],
        Registrations: {Days: [{Day: "2026-09-25T00:00:00Z", Open: 3, Approval: 1, Invitation: 0}, {Day: "2026-09-26T00:00:00Z", Open: 0, Approval: 0, Invitation: 2}], Total: 6},
        Teams: {
            MinSize: 2, MaxSize: 4, Total: 5, PendingInvitees: 2, WithoutTeam: 3,
            Histogram: [{Members: 0, Teams: 0}, {Members: 1, Teams: 2}, {Members: 2, Teams: 3}, {Members: 3, Teams: 0}, {Members: 4, Teams: 0}],
            Incomplete: [{ID: "t1", Name: "Alpha", Members: 1, PendingInvitees: 2}],
        },
        Answers: {Respondents: 4, Questions: [
            {Key: "city", Label: "Місто", Input: "select", Asked: 4, Answered: 4, Distinct: 0, Buckets: [{Label: "Київ", Count: 3}, {Label: "Львів", Count: 1}], Min: null, Max: null, Avg: null},
            {Key: "nick", Label: "Нік", Input: "text", Asked: 4, Answered: 4, Distinct: 3, Buckets: [{Label: "ace", Count: 2}], Min: null, Max: null, Avg: null},
            {Key: "age", Label: "Вік", Input: "number", Asked: 4, Answered: 3, Distinct: 0, Buckets: [{Label: "20", Count: 2}, {Label: "21", Count: 1}], Min: 20, Max: 21, Avg: 20.33},
        ]},
        DropOff: {Total: 3, Rows: [
            {UserID: "u1", Name: "Ірина Коваль", Email: "ira@example.com", TeamName: "Alpha", RegisteredAt: "2026-09-25T10:00:00Z", ApprovedAt: "2026-09-25T11:00:00Z", OpenedTasks: 2},
            {UserID: "u2", Name: "", Email: "bob@example.com", TeamName: "", RegisteredAt: "2026-09-26T10:00:00Z", ApprovedAt: null, OpenedTasks: 0},
        ]},
        Period: {From: null, To: null}, ...extra,
    };
}

function mockApi(body: unknown, status = 200) {
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response(JSON.stringify(status === 200 ? {Status: {Code: 0}, Data: body} : {Status: {Code: 1}}), {status});
    }) as typeof fetch;
    return calls;
}

function renderWith(node: React.ReactNode) {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>{node}</QueryClientProvider>);
}

// What the tab of the registration page does with the answer.
function Answers() {
    const {data, pending} = useRegistrationAnswers();
    return data?.Questions.length ? <RegistrationAnswers answers={data} /> : <p>{pending ? "pending" : "none"}</p>;
}

describe("Registration answers", () => {
    it("counts the answers per question for who reads the statistics", async () => {
        const calls = mockApi(participants());
        const load = globalThis.fetch;
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => String(input).endsWith("/analytics/access")
            ? new Response(JSON.stringify({Status: {Code: 0}, Data: {Sections: true, Sensitive: false}}))
            : load(input, init)) as typeof fetch;
        renderWith(<Answers />);
        const answers = await screen.findByRole("region", {name: "Відповіді на форму реєстрації"});
        expect(within(answers).getByText("Місто")).toBeTruthy();
        expect(within(answers).getAllByText("Відповіли: 4 з 4")).toHaveLength(2);
        expect(within(answers).getByText("ace")).toBeTruthy();
        expect(within(answers).getByText(/від 20 до 21, у середньому 20,33/)).toBeTruthy();
        expect(calls.some(url => url.endsWith("/manage/analytics/participants"))).toBe(true);
    });

    it("asks for no answers without the right to the statistics", async () => {
        const asked: string[] = [];
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            asked.push(String(input));
            return new Response(JSON.stringify({Status: {Code: 1}}), {status: 403});
        }) as typeof fetch;
        renderWith(<Answers />);
        expect(await screen.findByText("none")).toBeTruthy();
        expect(asked.some(url => url.endsWith("/analytics/participants"))).toBe(false);
    });
});

describe("Participants", () => {
    it("holds the place of the counters while the numbers are on their way", () => {
        globalThis.fetch = vi.fn(() => new Promise<Response>(() => undefined)) as typeof fetch;
        renderWith(<ParticipantsSections tiles />);
        const tiles = screen.getByRole("region", {name: "Ключові числа"});
        expect(tiles.querySelectorAll(".event-analytics-stat")).toHaveLength(4);
    });

    it("shows the funnel, registrations, team fill, answers and the drop-off list", async () => {
        const calls = mockApi(participants());
        renderWith(<ParticipantsSections tiles />);
        await screen.findByText("Ірина Коваль");
        const funnel = screen.getByRole("region", {name: "Воронка участі"});
        expect(within(funnel).getByTestId("chart").getAttribute("data-points")).toBe("6");
        expect(screen.getByRole("region", {name: "Реєстрації за днями"})).toBeTruthy();
        const fill = screen.getByRole("region", {name: "Заповнення команд"});
        expect(within(fill).getByText("Alpha")).toBeTruthy();
        expect(within(fill).getByText("1 з 2")).toBeTruthy();
        expect(within(fill).getByText(/Запрошених до команд, які ще не приєдналися: 2/)).toBeTruthy();
        expect(screen.queryByRole("region", {name: "Відповіді на форму реєстрації"})).toBeNull();
        const dropoff = screen.getByRole("region", {name: "Затверджені без жодної спроби"});
        expect(within(dropoff).getByText("Ірина Коваль")).toBeTruthy();
        expect(within(dropoff).getByText("bob@example.com")).toBeTruthy();
        expect(calls.some(url => url.endsWith("/manage/analytics/participants"))).toBe(true);
    });

    it("sorts the drop-off list by a column", async () => {
        mockApi(participants());
        renderWith(<ParticipantsSections tiles />);
        const list = await screen.findByRole("region", {name: "Затверджені без жодної спроби"});
        const first = () => within(list).getAllByRole("row")[1].textContent;
        await within(list).findByText("Ірина Коваль");
        expect(first()).toContain("Ірина Коваль");
        const opened = within(list).getAllByRole("columnheader").at(-1)!;
        fireEvent.click(within(opened).getByRole("button"));
        expect(first()).toContain("bob@example.com");
        expect(opened.getAttribute("aria-sort")).toBe("ascending");
    });

    it("searches the drop-off list and says so when nobody matches", async () => {
        mockApi(participants());
        renderWith(<ParticipantsSections tiles />);
        await screen.findByText("Ірина Коваль");
        const dropoff = screen.getByRole("region", {name: "Затверджені без жодної спроби"});
        fireEvent.change(within(dropoff).getByRole("searchbox"), {target: {value: "zzz"}});
        expect(within(dropoff).getByText("Нікого не знайдено")).toBeTruthy();
        fireEvent.change(within(dropoff).getByRole("searchbox"), {target: {value: "ira@"}});
        expect(within(dropoff).getByText("Ірина Коваль")).toBeTruthy();
        expect(within(dropoff).queryByText("bob@example.com")).toBeNull();
    });

    it("leaves out team fill for an individual event and shows empty states in place", async () => {
        event.Participation = 0;
        mockApi(participants({
            TeamMode: false, Funnel: [{Stage: "registered", Count: 0}, {Stage: "in_team", Count: 0}], Registrations: {Days: [], Total: 0},
            Answers: {Respondents: 0, Questions: []}, DropOff: {Total: 0, Rows: []},
        }));
        renderWith(<ParticipantsSections tiles />);
        await screen.findByText("Ще немає учасників");
        const funnel = screen.getByRole("region", {name: "Воронка участі"});
        expect(within(funnel).getByText("Ще немає учасників")).toBeTruthy();
        expect(screen.queryByRole("region", {name: "Заповнення команд"})).toBeNull();
        expect(within(screen.getByRole("region", {name: "Затверджені без жодної спроби"})).queryByRole("columnheader", {name: "Команда"})).toBeNull();
        expect(within(screen.getByRole("region", {name: "Затверджені без жодної спроби"})).getByText("Усі затверджені учасники вже пробували завдання")).toBeTruthy();
    });

    it("shows a load error with a retry", async () => {
        mockApi(null, 500);
        renderWith(<ParticipantsSections tiles />);
        expect((await screen.findAllByRole("button", {name: "Спробувати ще раз"})).length).toBeGreaterThan(0);
    });
});

describe("people model", () => {
    it("shows each funnel stage's share of the previous one", () => {
        const rows = funnelRows(participants().Funnel as never);
        expect(rows[1].ofPrevious).toBe("500%");
        expect(rows[2].ofFirst).toBe("90%");
        expect(rows[0].ofPrevious).toBe("—");
    });

    it("filters the drop-off list by name, email or team", () => {
        const rows = participants().DropOff.Rows;
        expect(filterDropOff(rows, "коваль")).toHaveLength(1);
        expect(filterDropOff(rows, "ALPHA")).toHaveLength(1);
        expect(filterDropOff(rows, "")).toHaveLength(2);
    });

});
