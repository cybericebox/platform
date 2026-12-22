// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {RunPulseSchema} from "@/api/manageRun";

const api = vi.hoisted(() => ({pulse: vi.fn(), recreate: vi.fn()}));
vi.mock("@/api/manageRun", async importOriginal => ({...await importOriginal<typeof import("@/api/manageRun")>(), getRunPulse: () => api.pulse()}));
vi.mock("@/api/manageLabs", async importOriginal => ({...await importOriginal<typeof import("@/api/manageLabs")>(), recreateStand: (...args: unknown[]) => api.recreate(...args)}));

const {RunningBlocks} = await import("./RunningBlocks");

afterEach(() => { cleanup(); Object.values(api).forEach(mock => mock.mockReset()); });

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const pulse = (over: Record<string, unknown> = {}) => RunPulseSchema.parse({AsOf: "2026-10-01T10:00:00Z", Teams: {Active: 3, Total: 5}, Solves: 0, LastSolveAt: null, AnswersAllowed: true, ...over});
const mount = (value: unknown, onAnnounce = vi.fn()) => {
    api.pulse.mockResolvedValue(value);
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><RunningBlocks eventID="e1" onAnnounce={onAnnounce} /></QueryClientProvider>);
    return onAnnounce;
};
const stand = (team: number, name: string, task: string, over: Record<string, unknown> = {}) => ({TeamID: ID(team), TeamName: name, ChallengeID: ID(90), ChallengeName: task, ReasonCode: "lab_failed", Device: "", ...over});

describe("RunningBlocks", () => {
    it("draws nothing when nothing needs the organizer", async () => {
        mount(pulse());
        await waitFor(() => expect(api.pulse).toHaveBeenCalled());
        expect(document.querySelector(".event-now__blocks")).toBeNull();
    });
    it("lists a failed stand by team with its tasks and the reason from the code, and rebuilds it", async () => {
        mount(pulse({FailedStands: [stand(1, "Root Cause", "Night shift", {ReasonCode: "image_unavailable", Device: "reg/web:1"}), stand(1, "Root Cause", "Portal", {ReasonCode: "image_unavailable", Device: "reg/web:1"})], FailedStandsTotal: 2}));
        expect(await screen.findByText("Root Cause")).toBeTruthy();
        expect(screen.getByText("Night shift · Portal · Образ недоступний (reg/web:1)")).toBeTruthy();
        api.recreate.mockResolvedValue({});
        fireEvent.click(screen.getByRole("button", {name: "Перебудувати"}));
        await waitFor(() => expect(api.recreate).toHaveBeenCalledWith("e1", ID(1)));
    });
    it("offers to announce the tasks nobody has opened, with the names filled in", async () => {
        const onAnnounce = mount(pulse({Unopened: [{ChallengeID: ID(2), Name: "Firmware", OpenedForMinutes: 42}]}));
        expect(await screen.findByText("Завдання, які ніхто не відкривав")).toBeTruthy();
        expect(screen.getByText("Відкрите 42 хв")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Оголосити"}));
        expect(onAnnounce).toHaveBeenCalledWith(expect.stringContaining("«Firmware»"));
    });
    it("names the stuck teams once, with the total and a link to the full list", async () => {
        mount(pulse({Stuck: [{TeamID: ID(3), Name: "Gray Noise", WrongAttempts: 0, MinutesWithoutSolve: 55}, {TeamID: ID(4), Name: "Loud", WrongAttempts: 14, MinutesWithoutSolve: 40}], StuckTotal: 17}));
        expect(await screen.findByText("Gray Noise")).toBeTruthy();
        expect(screen.getByText("55 хв без розвʼязків")).toBeTruthy();
        expect(screen.getByText("40 хв без розвʼязків · хибних спроб: 14")).toBeTruthy();
        expect(screen.getByText("17")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Усі"}).getAttribute("href")).toBe("/manage/analytics/progress");
    });
    it("shows a wrong answer that several teams sent, and only with the right to read answers", async () => {
        const answers = [{ChallengeID: ID(5), Name: "Redirect", Answer: "ICE{admin}", Teams: 11, Attempts: 14}];
        mount(pulse({SameWrongAnswers: answers}));
        expect(await screen.findByText("ICE{admin} · 11 команд")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Перевірити"}).getAttribute("href")).toBe("/manage/submissions");
        cleanup();
        mount(pulse({SameWrongAnswers: answers, AnswersAllowed: false}));
        await waitFor(() => expect(api.pulse).toHaveBeenCalledTimes(2));
        expect(screen.queryByText("ICE{admin} · 11 команд")).toBeNull();
    });
});
