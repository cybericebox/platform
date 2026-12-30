// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const event = vi.hoisted(() => ({EventID: "01a0d498-32b3-7a38-8355-30cc209f56ab", Participation: 1, LogoURL: null}));
import {ManagerContext} from "@/components/event/manage/managerContext";
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event, canManage: true})}));
vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(window.location.search)}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));


import {AnalyticsTeams} from "./AnalyticsTeams";

afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const team = (id: string, name: string, extra: Record<string, unknown> = {}) => ({TeamID: id, Name: name, LastActionAt: ago(1), Solved: 2, Tasks: 13, Wrong: 3, Hints: 1, ...extra});
const teams = [team("a", "Blue"), team("b", "Red", {LastActionAt: ago(50), Hints: 0}), team("c", "Green", {LastActionAt: null, Solved: 0, Wrong: 0})];
const one = {
    Team: teams[1], Modules: [{ModuleID: "g1", Name: "Web", Solved: 1, Tasks: 2}], Stuck: [{ChallengeID: "c1", Name: "Base64", Wrong: 2, LastAt: ago(50)}], PeopleHidden: false,
    Members: [{UserID: "u1", Name: "Olena", Solved: ["Caesar"]}, {UserID: "u2", Name: "Taras", Solved: []}], Actions: [{Kind: "wrong", ChallengeID: "c1", Challenge: "Base64", At: ago(50)}],
};

function mockApi(detail: unknown = one) {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const reply = (data: unknown) => new Response(JSON.stringify({Status: {Code: 0}, Data: data}), {status: 200});
        return reply(/\/analytics\/teams\/./.test(url) ? detail : {Teams: teams, Final: false});
    }) as typeof fetch;
}

const show = () => render(<ManagerContext.Provider value={{event: event as never, canManage: true, canExport: true}}><QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><AnalyticsTeams /></QueryClientProvider></ManagerContext.Provider>);
const open = async (name: string) => {
    fireEvent.click((await screen.findAllByRole("button", {name}))[0]);
    return screen.findByRole("complementary", {name});
};

describe("Teams", () => {
    it("puts the longest idle first", async () => {
        mockApi();
        show();
        await screen.findByText("Blue");
        const rows = within(screen.getAllByRole("table")[0]).getAllByRole("row").slice(1).map(row => row.querySelector("strong")?.textContent);
        expect(rows).toEqual(["Green", "Red", "Blue"]);
    });

    it("opens the block of a team: modules, where it stopped, who did what, the last actions", async () => {
        mockApi();
        show();
        const panel = await open("Red");
        expect(await within(panel).findByText("Base64")).toBeTruthy();
        expect(panel.textContent).toContain("2 з 13 · без дій 2 дні");
        expect(within(panel).getByText("1 з 2")).toBeTruthy();
        expect(within(panel).getByText("Caesar")).toBeTruthy();
        expect(within(panel).getByText("нічого")).toBeTruthy();
        expect(within(panel).getByText("Хибна відповідь · Base64")).toBeTruthy();
    });

    it("leaves the people out when the server hides them", async () => {
        mockApi({...one, PeopleHidden: true, Members: []});
        show();
        const panel = await open("Red");
        await within(panel).findByText("Base64");
        expect(within(panel).queryByRole("region", {name: "Учасники"})).toBeNull();
    });
});
