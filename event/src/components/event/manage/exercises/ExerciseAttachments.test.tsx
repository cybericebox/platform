// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ApiErrorCode} from "@/api/apiErrors";
import type {EventExerciseAttachment} from "@/api/manageChallenges";

const api = vi.hoisted(() => ({update: vi.fn(), fork: vi.fn(), revert: vi.fn(), detach: vi.fn()}));
vi.mock("@/api/manageChallenges", () => ({
    updateEventExercise: api.update, forkEventExercise: api.fork, revertEventExercise: api.revert, detachEventExercise: api.detach,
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

const attachment = {ID: "a1", ExerciseName: "Web", ExerciseID: "x1", VersionNumber: 1, LatestVersionNumber: 2, UpdateAvailable: true, Status: 0, Revision: 0, Resources: null, ChallengeCount: 0, VariantCount: 1,
    AvgDifficulty: 4.5, TaskCount: 2, TaskNames: ["Pinned one", "Pinned two"]} as unknown as EventExerciseAttachment;
const refreshAll = vi.fn(async () => undefined);
vi.mock("./useBoardSets", () => ({
    useBoardSets: () => ({
        attachments: {data: [attachment]}, groups: {data: []}, sets: {data: [{attachment, challenges: []}]}, pending: false, failed: false, error: null,
        retry: vi.fn(), refreshSets: vi.fn(), refreshAll,
    }),
}));
vi.mock("./useBoardMutations", () => ({useBoardMutations: () => ({saveShowing: vi.fn(), setHintsEnabled: vi.fn(), setMaxFlagAttempts: vi.fn()})}));
vi.mock("./ResourcePlanSummary", () => ({ResourcePlanSummary: () => null}));
vi.mock("./TaskRow", () => ({TaskRow: () => null, HintMark: () => null}));

import {toast} from "react-hot-toast";
import {ManageApiError} from "@/api/manage";
import {ExerciseAttachments} from "./ExerciseAttachments";

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => {cleanup(); vi.resetAllMocks();});

const teams = [{ID: "t1", Name: "Red"}, {ID: "t2", Name: ""}];
const running = () => new ManageApiError(409, ApiErrorCode.ExerciseStandsRunning, undefined, {teams});

describe("a module whose connector lost access", () => {
    it("warns beside the module and names who connected it", async () => {
        Object.assign(attachment, {AccessLost: true, AttachedByName: "Olena Koval"});
        try {
            setup();
            expect((await screen.findAllByText(/Olena Koval/))[0].textContent).toContain("працює далі");
            expect(screen.getByText("доступ втрачено")).toBeTruthy();
        } finally {
            Object.assign(attachment, {AccessLost: false, AttachedByName: ""});
        }
    });
});

// The rest of a module stands in the details beside the list.
const openModule = async () => fireEvent.click(await screen.findByRole("button", {name: "Web"}));

function setup() {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><ExerciseAttachments /></QueryClientProvider>);
}

// The update button of the set's header opens the plain confirmation; confirming it hits the running-stage conflict.
async function openStandsDialog() {
    api.update.mockRejectedValueOnce(running());
    setup();
    fireEvent.keyDown(await screen.findByRole("button", {name: "Дії з модулем Web"}), {key: "Enter"});
    fireEvent.click(await screen.findByRole("menuitem", {name: "Оновити до нової версії"}));
    await screen.findByText("Оновити до версії 2?");
    const dialog = document.querySelector("dialog")!;
    fireEvent.click(within(dialog).getByRole("button", {name: "Оновити"}));
    await within(dialog).findByText("Перестворити стенди команд?");
    return dialog;
}

describe("running stage confirmation", () => {
    it("turns a 409 into the stand dialog with the teams, then retries with RecreateStands", async () => {
        const dialog = await openStandsDialog();
        expect(api.update).toHaveBeenCalledWith("e1", "a1", undefined, false);
        expect(dialog.textContent).toContain("Команди: Red, Команда організаторів");
        api.update.mockResolvedValueOnce(attachment);
        fireEvent.click(within(dialog).getByRole("button", {name: "Перестворити стенди"}));
        await waitFor(() => expect(api.update).toHaveBeenLastCalledWith("e1", "a1", undefined, true));
        await waitFor(() => expect(refreshAll).toHaveBeenCalled());
        expect(toast.success).toHaveBeenCalled();
    });

    it("cancels without a retry", async () => {
        const dialog = await openStandsDialog();
        fireEvent.click(within(dialog).getByRole("button", {name: "Скасувати"}));
        await waitFor(() => expect(dialog.hasAttribute("open")).toBe(false));
        expect(api.update).toHaveBeenCalledTimes(1);
    });
});

describe("compact set card", () => {
    const MIB = 1024 ** 2;
    const res = (cpu: number, mib: number, devices: number) => ({Blocks: devices * 4, CPUMillicores: cpu, MemoryBytes: mib * MIB, Devices: devices});
    it("keeps one row per module: name with the lab popover, the count, the points and when it shows; the rest is inside", async () => {
        const saved = {...attachment};
        Object.assign(attachment, {ChallengeCount: 3, Infrastructure: true, Resources: {Min: res(500, 512, 2), Max: res(1000, 1024, 3)}, AvgDifficulty: 4, TaskCount: 3, TaskNames: ["A", "B", "C"], OpenMode: 2});
        try {
            setup();
            const row = (await screen.findByRole("button", {name: "Web"})).closest("tr")!;
            expect(document.getElementById("set-tasks-a1")).toBeNull();
            expect(within(row).getByRole("img", {name: "Є стенд"}).querySelector("svg.lucide-server")).not.toBeNull();
            expect(within(row).getByRole("button", {name: "Завдання: 3. Показати назви"}).textContent).toBe("3");
            expect(within(row).getByText("Складний")).toBeTruthy();
            expect(within(row).getByRole("button", {name: "Показ модуля «Web»: Вручну"})).toBeTruthy();
            await openModule();
            const body = document.getElementById("set-tasks-a1")!;
            expect(within(body).getByText("Складний")).toBeTruthy();
            expect(within(body).getByRole("button", {name: "Оцінювання: Як у заходу. Показати подробиці"})).toBeTruthy();
            expect(body.querySelector("[data-resources-total]")).not.toBeNull();
        } finally {
            Object.assign(attachment, saved);
        }
    });
});

describe("flag repeat warning", () => {
    const limitText = "15 різних прапорів, а в заході може бути до 40 команд: після 15-ї команди прапори почнуть повторюватися.";
    function withRepeat(repeat: unknown, run: () => Promise<void>) {
        Object.assign(attachment, {FlagsRepeat: repeat});
        return run().finally(() => Object.assign(attachment, {FlagsRepeat: null}));
    }

    it("marks the row and says how many flags and teams, once, as a warning (not an error) in the details", () => withRepeat({Flags: 15, Teams: 40, Reason: "limit"}, async () => {
        setup();
        await screen.findByRole("button", {name: "Web"});
        expect(screen.getByRole("img", {name: limitText})).toBeTruthy();
        expect(screen.queryByText(limitText, {selector: "span:not([role=tooltip])"})).toBeNull();
        await openModule();
        const text = await within(screen.getByRole("complementary")).findByText(limitText);
        const block = text.closest(".event-exercise-set__warning")!;
        expect(block.closest("table")).toBeNull();
        expect(block.className).toContain("event-exercise-set__warning--warn");
    }));

    it("names the teams that exist now when the event has no team limit, and a pool already used up", async () => {
        await withRepeat({Flags: 15, Teams: 16, Reason: "teams"}, async () => {
            setup();
            expect(await screen.findByText("15 різних прапорів, а команд уже 16: прапори повторюватимуться.")).toBeTruthy();
        });
        cleanup();
        await withRepeat({Flags: 15, Teams: 3, Reason: "repeated"}, async () => {
            setup();
            expect(await screen.findByText("Прапори вже повторюються: усі 15 видано.")).toBeTruthy();
        });
    });

    it("is hidden otherwise", async () => {
        setup();
        await openModule();
        expect(document.querySelector(".event-exercise-set__warning")).toBeNull();
    });
});

describe("the set's pinned stats", () => {
    it("shows the average difficulty and the subtask count; the count opens the names and never opens the module", async () => {
        setup();
        const row = (await screen.findByRole("button", {name: "Web"})).closest("tr")!;
        const count = within(row).getByRole("button", {name: "Завдання: 2. Показати назви"});
        const panel = document.getElementById(count.getAttribute("popovertarget")!)!;
        expect([...panel.querySelectorAll("li")].map(item => item.textContent)).toEqual(["Pinned one", "Pinned two"]);
        fireEvent.click(count);
        expect(screen.queryByRole("complementary")).toBeNull();
        await openModule();
        expect(within(screen.getByRole("complementary")).getByText("Експертний")).toBeTruthy();
    });
});
