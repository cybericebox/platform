// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const api = vi.hoisted(() => ({access: vi.fn(), labs: vi.fn(), recreate: vi.fn(), tasks: vi.fn(), inactive: vi.fn(), wrong: vi.fn(), analytics: vi.fn()}));
vi.mock("@/api/manage", async importOriginal => ({...await importOriginal<typeof import("@/api/manage")>(), getManageAccess: () => api.access()}));
vi.mock("@/api/manageLabs", async importOriginal => ({...await importOriginal<typeof import("@/api/manageLabs")>(), getManageLabs: () => api.labs(), recreateStand: (...args: unknown[]) => api.recreate(...args)}));
vi.mock("@/api/manageAnalytics", async importOriginal => ({...await importOriginal<typeof import("@/api/manageAnalytics")>(), getAnalyticsAccess: () => api.analytics()}));
vi.mock("@/api/manageAnalyticsTasks", async importOriginal => ({...await importOriginal<typeof import("@/api/manageAnalyticsTasks")>(),
    getAnalyticsTasks: () => api.tasks(), getAnalyticsInactive: () => api.inactive(), getAnalyticsWrongAnswers: (_: string, id: string) => api.wrong(id)}));

const {RunningBlocks} = await import("./RunningBlocks");

afterEach(() => { cleanup(); Object.values(api).forEach(mock => mock.mockReset()); });

const mount = (onAnnounce = vi.fn()) => {
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><RunningBlocks eventID="e1" onAnnounce={onAnnounce} /></QueryClientProvider>);
    return onAnnounce;
};
const setup = (over: {stands?: unknown[]; tasks?: unknown[]; inactive?: unknown[]; wrong?: Record<string, unknown[]>; infra?: boolean; sections?: boolean} = {}) => {
    api.access.mockResolvedValue({CanManage: true, CanExport: true, InfrastructureAllowed: over.infra ?? true});
    api.analytics.mockResolvedValue({Sections: over.sections ?? true, Sensitive: false, People: false});
    api.labs.mockResolvedValue({Items: over.stands ?? []});
    api.tasks.mockResolvedValue({Tasks: over.tasks ?? []});
    api.inactive.mockResolvedValue({Teams: over.inactive ?? []});
    api.wrong.mockImplementation(async (id: string) => ({Answers: over.wrong?.[id] ?? []}));
};
const task = (id: string, name: string, over: Record<string, number> = {}) => ({ChallengeID: id, Name: name, Attempts: 0, Correct: 0, TeamsOpened: 5, ...over});

describe("RunningBlocks", () => {
    it("draws nothing when nothing needs the organizer", async () => {
        setup({tasks: [task("t1", "Web")]});
        mount();
        await waitFor(() => expect(api.inactive).toHaveBeenCalled());
        expect(document.querySelector(".event-now__blocks")).toBeNull();
    });
    it("lists the failed stands and rebuilds one", async () => {
        setup({stands: [{TeamID: "a", TeamName: "Root Cause", Status: "failed", Reason: "no memory", Labs: [{ChallengeName: "Night shift", Status: "failed"}, {ChallengeName: "Portal", Status: "ready"}]}, {TeamID: "b", TeamName: "Fine", Status: "ready", Reason: "", Labs: []}]});
        mount();
        expect(await screen.findByText("Root Cause")).toBeTruthy();
        expect(screen.queryByText("Fine")).toBeNull();
        expect(screen.getByText("Night shift · no memory")).toBeTruthy();
        api.recreate.mockResolvedValue({});
        fireEvent.click(screen.getByRole("button", {name: "Перебудувати"}));
        await waitFor(() => expect(api.recreate).toHaveBeenCalledWith("e1", "a"));
    });
    it("does not read the stands of an event without infrastructure", async () => {
        setup({infra: false});
        mount();
        await waitFor(() => expect(api.access).toHaveBeenCalled());
        expect(api.labs).not.toHaveBeenCalled();
    });
    it("offers to announce the tasks nobody has opened, with the names filled in", async () => {
        setup({tasks: [task("t1", "Firmware", {TeamsOpened: 0}), task("t2", "Web")]});
        const onAnnounce = mount();
        expect(await screen.findByText("Завдання, які ніхто не відкривав")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Оголосити"}));
        expect(onAnnounce).toHaveBeenCalledWith(expect.stringContaining("«Firmware»"));
    });
    it("names the teams without action and links to the full list", async () => {
        setup({inactive: [{TeamID: "a", Name: "Gray Noise", IdleMinutes: 55}]});
        mount();
        expect(await screen.findByText("Gray Noise")).toBeTruthy();
        expect(screen.getByText("55 хв без дій")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Усі"}).getAttribute("href")).toBe("/manage/analytics/progress");
    });
    it("shows a wrong answer that several teams sent, and only then", async () => {
        setup({tasks: [task("t1", "Redirect", {Attempts: 30, Correct: 2})], wrong: {t1: [{Answer: "ICE{admin}", Attempts: 11, Teams: 11}, {Answer: "x", Attempts: 1, Teams: 1}]}});
        mount();
        expect(await screen.findByText("ICE{admin} · 11 команд")).toBeTruthy();
        expect(screen.queryByText(/x · /)).toBeNull();
        expect(screen.getByRole("link", {name: "Перевірити"}).getAttribute("href")).toBe("/manage/submissions");
    });
    it("skips the analytics blocks for an organizer without analytics", async () => {
        setup({sections: false, tasks: [task("t1", "Firmware", {TeamsOpened: 0})]});
        mount();
        await waitFor(() => expect(api.analytics).toHaveBeenCalled());
        expect(api.tasks).not.toHaveBeenCalled();
    });
});
