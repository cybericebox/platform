// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {RunPulseSchema} from "@/api/manageRun";
import {EventExerciseAttachmentSchema} from "@/api/manageChallenges";

const api = vi.hoisted(() => ({pulse: vi.fn(), recreate: vi.fn(), attachments: vi.fn(), open: vi.fn(), access: vi.fn(), reports: vi.fn()}));
vi.mock("@/api/manageAnalytics", async importOriginal => ({...await importOriginal<typeof import("@/api/manageAnalytics")>(), getAnalyticsAccess: () => api.access()}));
vi.mock("@/api/manageFairplay", async importOriginal => ({...await importOriginal<typeof import("@/api/manageFairplay")>(), getReports: (...args: unknown[]) => api.reports(...args)}));
vi.mock("@/api/manageChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/manageChallenges")>(), getEventExerciseAttachments: () => api.attachments(), openEventExercise: (...args: unknown[]) => api.open(...args)}));
vi.mock("@/api/manageRun", async importOriginal => ({...await importOriginal<typeof import("@/api/manageRun")>(), getRunPulse: () => api.pulse()}));
vi.mock("@/api/manageLabs", async importOriginal => ({...await importOriginal<typeof import("@/api/manageLabs")>(), recreateStand: (...args: unknown[]) => api.recreate(...args)}));

const {RunningBlocks} = await import("./RunningBlocks");

beforeEach(() => {
    api.access.mockResolvedValue({Sensitive: false});
    HTMLDialogElement.prototype.showModal = function () {this.open = true;};
    HTMLDialogElement.prototype.close = function () {this.open = false;};
});
afterEach(() => { cleanup(); Object.values(api).forEach(mock => mock.mockReset()); });

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const pulse = (over: Record<string, unknown> = {}) => RunPulseSchema.parse({AsOf: "2026-10-01T10:00:00Z", Teams: {Active: 3, Total: 5}, Solves: 0, LastSolveAt: null, AnswersAllowed: true, ...over});
const mount = (value: unknown, onAnnounce = vi.fn()) => {
    api.pulse.mockResolvedValue(value);
    if (!api.attachments.getMockImplementation()) api.attachments.mockResolvedValue([]);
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
        expect(screen.getByRole("link", {name: "Перевірити"}).getAttribute("href")).toBe(`/manage/submissions?challengeId=${answers[0].ChallengeID}`);
        cleanup();
        mount(pulse({SameWrongAnswers: answers, AnswersAllowed: false}));
        await waitFor(() => expect(api.pulse).toHaveBeenCalledTimes(2));
        expect(screen.queryByText("ICE{admin} · 11 команд")).toBeNull();
    });
    it("lists a big task that waits for the button and opens it after a confirmation", async () => {
        const task = EventExerciseAttachmentSchema.parse({ID: ID(70), ExerciseID: ID(71), ExerciseName: "Нічна зміна", ExerciseVersionID: ID(72), VariantMode: 0, FixedVariantIndex: null, Revision: 1, Status: 0, CreatedAt: "2026-10-01T10:00:00Z", OpenMode: 2, StageID: null});
        api.attachments.mockResolvedValue([task, {...task, ID: ID(73), ExerciseName: "Уже відкрите", OpenedAt: "2026-10-01T10:00:00Z"}]);
        api.open.mockResolvedValue({OpenedAt: "2026-10-01T11:00:00Z"});
        mount(pulse());
        expect(await screen.findByText("Нічна зміна")).toBeTruthy();
        expect(screen.queryByText("Уже відкрите")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Відкрити"}));
        expect(await screen.findByText("Відкрити «Нічна зміна» для команд?")).toBeTruthy();
        expect(api.open).not.toHaveBeenCalled();
        fireEvent.click(screen.getAllByRole("button", {name: "Відкрити"}).at(-1)!);
        await waitFor(() => expect(api.open).toHaveBeenCalledWith("e1", ID(70)));
        await waitFor(() => expect(screen.queryByText("Нічна зміна")).toBeNull());
    });
    it("hides the button of a task whose part does not run", async () => {
        const task = EventExerciseAttachmentSchema.parse({ID: ID(70), ExerciseID: ID(71), ExerciseName: "Нічна зміна", ExerciseVersionID: ID(72), VariantMode: 0, FixedVariantIndex: null, Revision: 1, Status: 0, CreatedAt: "2026-10-01T10:00:00Z", OpenMode: 2, StageID: ID(80)});
        api.attachments.mockResolvedValue([task]);
        api.pulse.mockResolvedValue(pulse());
        render(<QueryClientProvider client={new QueryClient()}><RunningBlocks eventID="e1" onAnnounce={vi.fn()} runs={() => false} /></QueryClientProvider>);
        await waitFor(() => expect(api.attachments).toHaveBeenCalled());
        expect(screen.queryByText("Нічна зміна")).toBeNull();
    });
});

describe("the forms that wait for a check", () => {
    const waiting = (forms: Array<[number, string, number]>) => ({Count: forms.reduce((sum, form) => sum + form[2], 0), OldestSince: "2026-10-01T09:00:00Z", Forms: forms.map(([n, Title, Count]) => ({FormID: ID(n), Title, Count, Since: "2026-10-01T09:00:00Z"}))});
    it("is one row per form with its number and a link to that very form, the state chosen", async () => {
        mount(pulse({WaitingChecks: waiting([[7, "Proof", 5], [8, "Waiver", 2]])}));
        expect(await screen.findByText("Форми на перевірці")).toBeTruthy();
        expect(screen.getByText("Proof")).toBeTruthy();
        expect(screen.getByText("Waiver")).toBeTruthy();
        const links = screen.getAllByRole("link", {name: "Перевірити"});
        expect(links.map(link => link.getAttribute("href"))).toEqual([`/manage/surveys?form=${ID(7)}&tab=answers&state=submitted`, `/manage/surveys?form=${ID(8)}&tab=answers&state=submitted`]);
        expect(screen.getByText("7")).toBeTruthy();
    });
    it("shows five forms and says how many more", async () => {
        mount(pulse({WaitingChecks: waiting([[1, "F1", 9], [2, "F2", 8], [3, "F3", 7], [4, "F4", 6], [5, "F5", 5], [6, "F6", 4], [7, "F7", 3]])}));
        expect(await screen.findByText("F5")).toBeTruthy();
        expect(screen.queryByText("F6")).toBeNull();
        expect(screen.getByText("ще 2")).toBeTruthy();
        expect(screen.getAllByRole("link", {name: "Перевірити"})).toHaveLength(5);
    });
    it("is not drawn when nothing waits, not even as a zero", async () => {
        mount(pulse({WaitingChecks: waiting([])}));
        await waitFor(() => expect(api.pulse).toHaveBeenCalled());
        expect(screen.queryByText("Форми на перевірці")).toBeNull();
        expect(document.querySelector(".event-now__blocks")).toBeNull();
    });
    it("is not drawn for who may not decide (the pulse has no such field)", async () => {
        mount(pulse());
        await waitFor(() => expect(api.pulse).toHaveBeenCalled());
        expect(screen.queryByText("Форми на перевірці")).toBeNull();
    });
});

describe("appeals and reports without an answer", () => {
    const report = (n: number, Kind: "appeal" | "problem", TeamName: string) => ({ID: ID(n), TeamID: ID(n + 1), TeamName, Kind, Status: "open"});

    it("shows them with a way to «Чесна гра», even when nothing else happens", async () => {
        api.access.mockResolvedValue({Sensitive: true});
        api.reports.mockResolvedValue([report(10, "appeal", "Root Cause"), report(20, "problem", "Night Shift")]);
        mount(pulse());
        expect(await screen.findByText("Звернення без відповіді")).toBeTruthy();
        expect(screen.getByText("Незгода з рішенням")).toBeTruthy();
        expect(screen.getByText("Проблема")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Перевірити"}).getAttribute("href")).toBe("/manage/fairplay");
        expect(api.reports).toHaveBeenCalledWith("e1", {status: "open"});
    });
    it("draws nothing when nobody waits", async () => {
        api.access.mockResolvedValue({Sensitive: true});
        api.reports.mockResolvedValue([]);
        mount(pulse());
        await waitFor(() => expect(api.reports).toHaveBeenCalled());
        expect(screen.queryByText("Звернення без відповіді")).toBeNull();
    });
    it("asks for nothing without the right to read them", async () => {
        mount(pulse());
        await waitFor(() => expect(api.access).toHaveBeenCalled());
        await waitFor(() => expect(api.pulse).toHaveBeenCalled());
        expect(api.reports).not.toHaveBeenCalled();
    });
});
