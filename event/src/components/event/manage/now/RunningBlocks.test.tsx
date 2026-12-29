// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {RunPulseSchema} from "@/api/manageRun";
import {EventExerciseAttachmentSchema} from "@/api/manageChallenges";

const api = vi.hoisted(() => ({pulse: vi.fn(), recreate: vi.fn(), attachments: vi.fn(), open: vi.fn(), access: vi.fn(), reports: vi.fn()}));
vi.mock("@/api/manageAnalytics", async importOriginal => ({...await importOriginal<typeof import("@/api/manageAnalytics")>(), getAnalyticsAccess: () => api.access()}));
vi.mock("@/api/manageFairplay", async importOriginal => ({...await importOriginal<typeof import("@/api/manageFairplay")>(), getReportsPage: (...args: unknown[]) => api.reports(...args)}));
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
const pulse = (over: Record<string, unknown> = {}) => RunPulseSchema.parse({AsOf: "2026-10-01T10:00:00Z", Teams: {Active: 3, Total: 5}, Solves: 0, LastSolveAt: null, ...over});
const mount = (value: unknown, onAnnounce = vi.fn()) => {
    api.pulse.mockResolvedValue(value);
    if (!api.attachments.getMockImplementation()) api.attachments.mockResolvedValue([]);
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><RunningBlocks eventID="e1" /></QueryClientProvider>);
    return onAnnounce;
};
const stand = (team: number, name: string, task: string, over: Record<string, unknown> = {}) => ({TeamID: ID(team), TeamName: name, ChallengeID: ID(90), ChallengeName: task, ReasonCode: "lab_failed", Device: "", ...over});

describe("RunningBlocks", () => {
    it("draws nothing when nothing needs the organizer", async () => {
        mount(pulse());
        await waitFor(() => expect(api.pulse).toHaveBeenCalled());
        expect(document.querySelector(".event-now__issue")).toBeNull();
    });
    it("lists a failed stand by team with its tasks and the reason from the code, and rebuilds it", async () => {
        mount(pulse({FailedStands: [stand(1, "Root Cause", "Night shift", {ReasonCode: "image_unavailable", Device: "reg/web:1"}), stand(1, "Root Cause", "Portal", {ReasonCode: "image_unavailable", Device: "reg/web:1"})], FailedStandsTotal: 2}));
        expect(await screen.findByText("Стенд команди «Root Cause» впав")).toBeTruthy();
        expect(screen.getByText("Night shift · Portal · Образ недоступний (reg/web:1)")).toBeTruthy();
        api.recreate.mockResolvedValue({});
        fireEvent.click(screen.getByRole("button", {name: "Перестворити"}));
        await waitFor(() => expect(api.recreate).toHaveBeenCalledWith("e1", ID(1)));
    });
    it("says the stuck teams in one row, with their total and the way to the teams", async () => {
        mount(pulse({Stuck: [{TeamID: ID(3), Name: "Gray Noise", WrongAttempts: 0, MinutesWithoutSolve: 55}, {TeamID: ID(4), Name: "Loud", WrongAttempts: 14, MinutesWithoutSolve: 40}], StuckTotal: 17}));
        const row = await screen.findByRole("link", {name: /17 команд без розвʼязків понад 30 хв/});
        expect(row.textContent).toContain("Gray Noise (55 хв), Loud (40 хв)…");
        expect(row.getAttribute("href")).toBe("/manage/results/analytics/teams");
    });
    it("leads to the one stuck team itself", async () => {
        mount(pulse({Stuck: [{TeamID: ID(3), Name: "Gray Noise", WrongAttempts: 0, MinutesWithoutSolve: 55}], StuckTotal: 1}));
        expect((await screen.findByRole("link", {name: /Gray Noise/})).getAttribute("href")).toBe(`/manage/participants?team=${ID(3)}`);
    });
    it("lists a big task that waits for the button and opens it after a confirmation", async () => {
        const task = EventExerciseAttachmentSchema.parse({ID: ID(70), ExerciseID: ID(71), ExerciseName: "Нічна зміна", ExerciseVersionID: ID(72), VariantMode: 0, FixedVariantIndex: null, Revision: 1, Status: 0, CreatedAt: "2026-10-01T10:00:00Z", OpenMode: 2, StageID: null});
        api.attachments.mockResolvedValue([task, {...task, ID: ID(73), ExerciseName: "Уже відкрите", OpenedAt: "2026-10-01T10:00:00Z"}]);
        api.open.mockResolvedValue({OpenedAt: "2026-10-01T11:00:00Z"});
        mount(pulse());
        expect(await screen.findByText("«Нічна зміна» чекає на кнопку")).toBeTruthy();
        expect(screen.queryByText(/Уже відкрите/)).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Відкрити"}));
        expect(await screen.findByText("Відкрити модуль для команд?")).toBeTruthy();
        expect(api.open).not.toHaveBeenCalled();
        fireEvent.click(screen.getAllByRole("button", {name: "Відкрити"}).at(-1)!);
        await waitFor(() => expect(api.open).toHaveBeenCalledWith("e1", ID(70)));
        await waitFor(() => expect(screen.queryByText("«Нічна зміна» чекає на кнопку")).toBeNull());
    });
    it("hides the button of a task whose part does not run", async () => {
        const task = EventExerciseAttachmentSchema.parse({ID: ID(70), ExerciseID: ID(71), ExerciseName: "Нічна зміна", ExerciseVersionID: ID(72), VariantMode: 0, FixedVariantIndex: null, Revision: 1, Status: 0, CreatedAt: "2026-10-01T10:00:00Z", OpenMode: 2, StageID: ID(80)});
        api.attachments.mockResolvedValue([task]);
        api.pulse.mockResolvedValue(pulse());
        render(<QueryClientProvider client={new QueryClient()}><RunningBlocks eventID="e1" runs={() => false} /></QueryClientProvider>);
        await waitFor(() => expect(api.attachments).toHaveBeenCalled());
        expect(screen.queryByText("«Нічна зміна» чекає на кнопку")).toBeNull();
    });
});

describe("the forms that wait for a check", () => {
    const waiting = (forms: Array<[number, string, number]>) => ({Count: forms.reduce((sum, form) => sum + form[2], 0), OldestSince: "2026-10-01T09:00:00Z", Forms: forms.map(([n, Title, Count]) => ({FormID: ID(n), Title, Count, Since: "2026-10-01T09:00:00Z"}))});
    it("is one row per form with its number and a link to that very form, the state chosen", async () => {
        mount(pulse({WaitingChecks: waiting([[7, "Proof", 5], [8, "Waiver", 2]])}));
        const first = await screen.findByRole("link", {name: /5 відповідей форми чекають на перевірку.*Proof/});
        expect(first.getAttribute("href")).toBe(`/manage/forms?form=${ID(7)}&tab=answers&state=submitted`);
        expect(screen.getByRole("link", {name: /2 відповіді форми чекають на перевірку.*Waiver/}).getAttribute("href")).toBe(`/manage/forms?form=${ID(8)}&tab=answers&state=submitted`);
    });
    it("shows five forms and says how many more", async () => {
        mount(pulse({WaitingChecks: waiting([[1, "F1", 9], [2, "F2", 8], [3, "F3", 7], [4, "F4", 6], [5, "F5", 5], [6, "F6", 4], [7, "F7", 3]])}));
        expect(await screen.findByText("F5")).toBeTruthy();
        expect(screen.queryByText("F6")).toBeNull();
        expect(screen.getByRole("link", {name: "ще 2"}).getAttribute("href")).toBe("/manage/forms");
    });
    it("is not drawn when nothing waits, not even as a zero", async () => {
        mount(pulse({WaitingChecks: waiting([])}));
        await waitFor(() => expect(api.pulse).toHaveBeenCalled());
        expect(screen.queryByText(/чека(є|ють) на перевірку/)).toBeNull();
        expect(document.querySelector(".event-now__issue")).toBeNull();
    });
    it("is not drawn for who may not decide (the pulse has no such field)", async () => {
        mount(pulse());
        await waitFor(() => expect(api.pulse).toHaveBeenCalled());
        expect(screen.queryByText(/чека(є|ють) на перевірку/)).toBeNull();
    });
});

describe("appeals and reports without an answer", () => {
    const report = (n: number, Kind: "appeal" | "problem", TeamName: string) => ({ID: ID(n), TeamID: ID(n + 1), TeamName, Kind, Status: "open"});

    it("says them in one row that leads to the reports, even when nothing else happens", async () => {
        api.access.mockResolvedValue({Sensitive: true});
        api.reports.mockResolvedValue({Items: [report(10, "appeal", "Root Cause"), report(20, "problem", "Night Shift")], Total: 2});
        mount(pulse());
        const row = await screen.findByRole("link", {name: /2 звернення без відповіді/});
        expect(row.textContent).toContain("Root Cause · Незгода з рішенням");
        expect(row.getAttribute("href")).toBe("/manage/fairplay/reports");
        expect(api.reports).toHaveBeenCalledWith("e1", {page: 1, pageSize: 100, status: ["open"]});
    });
    it("draws nothing when nobody waits", async () => {
        api.access.mockResolvedValue({Sensitive: true});
        api.reports.mockResolvedValue({Items: [], Total: 0});
        mount(pulse());
        await waitFor(() => expect(api.reports).toHaveBeenCalled());
        expect(screen.queryByText(/без відповіді/)).toBeNull();
    });
    it("asks for nothing without the right to read them", async () => {
        mount(pulse());
        await waitFor(() => expect(api.access).toHaveBeenCalled());
        await waitFor(() => expect(api.pulse).toHaveBeenCalled());
        expect(api.reports).not.toHaveBeenCalled();
    });
});
