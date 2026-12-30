// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {EventExerciseAttachment} from "@/api/manageChallenges";

const api = vi.hoisted(() => ({detach: vi.fn(), board: vi.fn(), attachments: vi.fn()}));
vi.mock("@/api/manageChallenges", () => ({
    detachEventExercise: api.detach, getEventTaskBoards: api.board, getEventExerciseAttachments: api.attachments,
    updateEventExercise: vi.fn(), forkEventExercise: vi.fn(), revertEventExercise: vi.fn(),
}));
vi.mock("@/api/manage", async () => ({
    ...(await vi.importActual<typeof import("@/api/manage")>("@/api/manage")),
    getManageConfig: async () => ({InfrastructureAllowed: true, MaxFlagAttempts: null}),
    getManageLifecycle: async () => ({Status: "not_published"}),
    getManageScoring: async () => ({ForceEventScoring: false}),
}));
vi.mock("@/api/manageLabs", () => ({getManageLabs: async () => ({})}));
vi.mock("@/api/manageStages", () => ({getManageStages: async () => []}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1"}, canManage: true})}));
vi.mock("./ResourcePlanSummary", () => ({ResourcePlanSummary: () => null}));
vi.mock("./HintsSwitch", () => ({HintsSwitch: () => null}));
vi.mock("./TaskRow", async () => ({...(await vi.importActual<object>("./TaskRow")), TaskRow: () => null, HintMark: () => null}));

import {ExerciseAttachments} from "./ExerciseAttachments";

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => {cleanup(); vi.resetAllMocks();});

const attachment = (n: number) => ({ID: `a${n}`, ExerciseName: `Set ${n}`, ExerciseID: `x${n}`, VersionNumber: 1, LatestVersionNumber: 1, UpdateAvailable: false, Status: 0, Revision: 0,
    Resources: null, ChallengeCount: 0, VariantCount: 1, HasAttempts: false, FlagsRepeat: null, AvgDifficulty: null, TaskCount: null, TaskNames: []}) as unknown as EventExerciseAttachment;

describe("removing one module from the event", () => {
    it("drops it from the fresh list without reloading the rest", async () => {
        const items = [attachment(1), attachment(2)];
        api.attachments.mockImplementation(async () => [...items]);
        api.board.mockImplementation(async () => []);
        api.detach.mockImplementation(async () => {items.splice(0, 1);});
        render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ExerciseAttachments /></QueryClientProvider>);
        const first = (await screen.findByRole("button", {name: "Set 1"})).closest("tr")!;
        const kept = screen.getByRole("button", {name: "Set 2"});
        api.board.mockClear();

        fireEvent.keyDown(within(first).getByRole("button", {name: "Дії з модулем Set 1"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Прибрати із заходу"}));
        fireEvent.click(within(document.querySelector("dialog")!).getByRole("button", {name: "Прибрати із заходу"}));

        await waitFor(() => expect(screen.queryByRole("button", {name: "Set 1"})).toBeNull());
        expect(api.detach).toHaveBeenCalledWith("e1", "a1", false);
        // The same node: the board never went away to reload.
        expect(screen.getByRole("button", {name: "Set 2"})).toBe(kept);
        await waitFor(() => expect(api.board).toHaveBeenCalled());
        // One read for the boards of all modules, however many are left.
        expect(api.board.mock.calls).toEqual([["e1"]]);
    });
});
