// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const demo = vi.hoisted(() => ({active: true, state: {status: 2, userID: "u", team: null as unknown}}));
const real = vi.hoisted(() => vi.fn(() => ({results: {data: undefined, isError: false}})));
vi.mock("@/components/event/ParticipantPreview", () => ({useParticipantPreview: () => demo}));
vi.mock("@/api/participantPreview", () => ({previewBoardKey: (id: string) => ["board", id], getPreviewBoard: async () => ({Challenges: [{EventChallengeID: "c", Points: 500, Hints: [], Snapshot: {name: "Task"}}]})}));
vi.mock("@/components/event/live/useLiveResults", () => ({useLiveResults: real}));
vi.mock("@/api/manageLive", async original => {
    const actual = await original<typeof import("@/api/manageLive")>();
    return {...actual, getResultsPageScreen: async () => ({Event: {EventID: "e", Name: "Захід", LogoURL: "", Theme: {}, Participation: 1, StartTime: "2026-01-01T00:00:00Z", FinishTime: null}, Layout: actual.defaultLiveLayout(), Stages: []})};
});
import {demoResults, ResultsBlock} from "./ResultsBlock";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("shows the demonstration its own team among invented ones and reads nothing of the real table", async () => {
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ResultsBlock eventID="e" builtin /></QueryClientProvider>);
    for (const name of ["Команда 2", "Команда 5", "Демонстраційна команда"]) expect((await screen.findAllByText(name)).length).toBeGreaterThan(0);
    for (const call of real.mock.calls as unknown as [string, boolean][]) expect(call[1]).toBe(false);
});

it("ends every line of a finished event at the points of the table", () => {
    const tasks = [{EventChallengeID: "a", Points: 300, Hints: [], ModuleName: "M", Snapshot: {name: "Done before"}, SolvedAt: "2026-01-03T00:00:00Z"},
        {EventChallengeID: "b", Points: 200, Hints: [], ModuleName: "M", Snapshot: {name: "Open"}}] as unknown as Parameters<typeof demoResults>[0];
    const finish = "2026-01-01T04:00:00Z";
    const results = demoResults(tasks, {status: 2, userID: "u", startedAt: "2026-01-02T00:00:00Z"} as Parameters<typeof demoResults>[1], "Own", number => `Team ${number}`, "2026-01-01T00:00:00Z", finish);
    for (const row of results.Scoreboard) {
        const line = results.Timeline.filter(step => step.EventTeamID === row.TeamID);
        expect(line.every(step => Date.parse(step.SolvedAt) <= Date.parse(finish))).toBe(true);
        expect(line.reduce((sum, step) => sum + step.Points, 0)).toBe(row.Points);
    }
});
