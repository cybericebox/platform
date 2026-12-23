// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const event = vi.hoisted(() => ({EventID: "01a0d498-32b3-7a38-8355-30cc209f56ab", Participation: 1, LogoURL: null}));
vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(window.location.search)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event, canManage: true})}));
vi.mock("echarts-for-react", () => ({default: () => <div data-testid="chart" />}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));

import {AnalyticsTeams} from "./AnalyticsTeams";
import {AnalyticsUsageSchema} from "@/api/manageAnalyticsUsage";

afterEach(() => { cleanup(); event.Participation = 1; window.history.replaceState(null, "", "/"); });

const past = new Date(Date.now() - 3_600_000).toISOString();
const period = {From: past, To: past};
const blue = "0190c6a4-0000-7000-8000-000000000001", red = "0190c6a4-0000-7000-8000-000000000002";
const matrix = {
    Tasks: [{ChallengeID: "0190c6a4-0000-7000-8000-0000000000c1", Name: "Web 1", ModuleName: ""}],
    Teams: [{TeamID: blue, Name: "Blue", Points: 100, Solved: 1}, {TeamID: red, Name: "Red", Points: 50, Solved: 0}],
    Cells: [{TeamID: blue, ChallengeID: "0190c6a4-0000-7000-8000-0000000000c1", Attempts: 1, SolvedAt: past}], Period: period,
};
const standTeam = (TeamID: string, TeamName: string, Status: string, FailureCount: number) => ({
    TeamID, TeamName, Status, Reason: "", StatusChangedAt: past, DeploySeconds: 95, Generations: 1, FailureCount, Unresolved: FailureCount, RecoveryAvgSeconds: null, RecoveryMaxSeconds: null,
    Failures: FailureCount ? [{At: past, Source: "stand", Task: "", Reason: "Deploy failed: quota", RecoverySeconds: null}] : [],
    Resources: {Devices: 0, PeakCPUMillicores: 0, PeakMemoryBytes: 0, Restarts: 0, RestartedDevices: 0}, VPN: {Sessions: 0, Users: 0, Members: 2, Seconds: 0, RxBytes: 0, TxBytes: 0, LastAt: null},
});
const stands = {
    Available: true, Period: period, Teams: [standTeam(blue, "Blue", "ready", 0), standTeam(red, "Red", "failed", 1)],
    Summary: {Teams: 2, Ready: 1, Creating: 0, Failed: 1, NotDeployed: 0, DeployAvgSeconds: 95, DeployMedianSeconds: 95, DeployMaxSeconds: 95, Failures: 1, Unresolved: 1, RecoveryAvgSeconds: null, RecoveryMaxSeconds: null, Restarts: 0, VPNTeams: 0, VPNSessions: 0, VPNRxBytes: 0, VPNTxBytes: 0},
};
const user = (UserID: string, UserName: string, TeamID: string, TeamName: string) => ({
    UserID, UserName, TeamID, TeamName, LastSeenAt: new Date(Date.now() - 5 * 60_000).toISOString(), LastLabAt: null,
    VPN: {Online: true, LastHandshakeAt: past, FirstAt: past, Sessions: 1, Seconds: 60, RxBytes: 1, TxBytes: 1, Recent: []},
    Proxy: {Requests: 0, BytesIn: 0, BytesOut: 0, FirstAt: null, LastAt: null}, Labs: [],
});
const usage = (extra: Record<string, unknown> = {}) => ({
    Available: true, At: past, Period: period, PeopleHidden: false,
    Summary: {Users: 1, OnlineNow: 1, VPNUsers: 1, ProxyUsers: 0, Sessions: 1, OnlineSeconds: 60, RxBytes: 1, TxBytes: 1, ProxyRequests: 0, ProxyBytes: 0},
    Users: [user("u1", "Ann", blue, "Blue")], ...extra,
});
const scores = {Teams: [], Series: [], Period: period};
const inactive = {Minutes: 5, AsOf: past, Running: true, Teams: [{TeamID: red, Name: "Red", LastActivityAt: null, IdleMinutes: 90, Points: 50}]};

function mockApi(data: {stands?: unknown; usage?: unknown} = {}) {
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        const body = url.includes("/progress/matrix") ? matrix : url.includes("/progress/inactive") ? inactive : url.includes("/progress/scores") ? scores
            : url.includes("/analytics/stands") ? data.stands ?? stands : url.includes("/analytics/usage") ? data.usage ?? usage() : undefined;
        return body === undefined ? new Response("{}", {status: 404}) : new Response(JSON.stringify({Status: {Code: 0}, Data: body}), {status: 200});
    }) as typeof fetch;
    return calls;
}
const renderTeams = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><AnalyticsTeams /></QueryClientProvider>);
const rowOf = (name: string) => screen.getByText(name, {selector: "strong"}).closest("tr")!;

describe("usage answer", () => {
    it("is read without the figures the event's staff do not get", () => {
        const user = {UserID: "u1", TeamID: "t1", LastSeenAt: null, LastLabAt: null, VPN: {Online: false, LastHandshakeAt: null, FirstAt: null, Sessions: 0, Seconds: 0, Recent: []},
            Proxy: {FirstAt: null, LastAt: null}, Labs: [{ChallengeID: "c1", Surface: "proxy", FirstAt: null, LastAt: null}]};
        const parsed = AnalyticsUsageSchema.parse({Available: true, At: "2026-09-29T10:00:00Z", Summary: {Users: 1, OnlineNow: 0, VPNUsers: 0, ProxyUsers: 1, Sessions: 0, OnlineSeconds: 0},
            Users: [user], Period: {From: "", To: ""}});
        expect(parsed.Users[0].Labs[0].Attempts).toBeNull();
    });
});

describe("Teams", () => {
    it("has one row per team with points, activity, stand and failures", async () => {
        const calls = mockApi();
        renderTeams();
        await screen.findByText("Blue", {selector: "strong"});
        expect(await within(rowOf("Blue")).findByText("5 хвилин тому")).toBeTruthy();
        expect(within(rowOf("Red")).getByText("Збій")).toBeTruthy();
        expect(await within(rowOf("Red")).findByText("Ще не було")).toBeTruthy();
        expect(calls.some(url => url.includes("/progress/inactive?minutes=5"))).toBe(true);
    });

    it("opens the score of that team alone, its stand and its members", async () => {
        const calls = mockApi();
        renderTeams();
        await screen.findByText("Blue", {selector: "strong"});
        fireEvent.click(await screen.findByRole("button", {name: "Подробиці: Blue"}));
        expect(await screen.findByRole("region", {name: "Динаміка балів"})).toBeTruthy();
        expect(within(await screen.findByRole("region", {name: "Учасники"})).getByText("Ann")).toBeTruthy();
        expect(calls.some(url => url.includes(`/progress/scores?top=0&teams=${blue}`))).toBe(true);
    });

    it("keeps the team, task and stand status of the address", async () => {
        window.history.replaceState(null, "", `/manage/analytics/teams?task=${matrix.Tasks[0].ChallengeID}&status=ready`);
        mockApi();
        renderTeams();
        await screen.findByText("Blue", {selector: "strong"});
        expect(within(rowOf("Blue")).getByText("Розвʼязано")).toBeTruthy();
        expect(screen.queryByText("Red", {selector: "strong"})).toBeNull();
    });

    it("leaves the stand columns out without infrastructure, and the members out for a totals-only viewer", async () => {
        mockApi({stands: {...stands, Available: false, Teams: []}, usage: usage({Available: false, Users: []})});
        renderTeams();
        await screen.findByText("Blue", {selector: "strong"});
        expect(screen.queryByRole("columnheader", {name: "Стенд"})).toBeNull();
        expect(within(rowOf("Blue")).getByText("менше 5 хв тому")).toBeTruthy();
    });

    it("is «Учасники» in an individual event: no word about teams and no member list", async () => {
        event.Participation = 0;
        mockApi({usage: usage({Users: [user("u1", "Olena", blue, "Blue")]})});
        const {container} = renderTeams();
        await screen.findByText("Blue", {selector: "strong"});
        expect(screen.getByRole("heading", {level: 1}).textContent).toBe("Учасники");
        fireEvent.click(await screen.findByRole("button", {name: "Подробиці: Blue"}));
        await screen.findByRole("region", {name: "Динаміка балів"});
        expect(screen.queryByRole("heading", {level: 3, name: "Учасники"})).toBeNull();
        expect(container.textContent).not.toMatch(/команд/i);
    });
});
