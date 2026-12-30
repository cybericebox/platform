// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {EventExerciseAttachment} from "@/api/manageChallenges";

const api = vi.hoisted(() => ({showing: vi.fn(), scoring: vi.fn(), detach: vi.fn(), board: vi.fn(), attachments: vi.fn()}));
const manager = vi.hoisted(() => ({canManage: true, status: "not_published"}));
vi.mock("@/api/manageChallenges", () => ({
    setModulesShowing: api.showing, bulkSetEventExerciseScoring: api.scoring, bulkDetachEventExercises: api.detach,
    getEventBoardChallenges: api.board, getEventExerciseAttachments: api.attachments,
    updateEventExercise: vi.fn(), forkEventExercise: vi.fn(), revertEventExercise: vi.fn(), detachEventExercise: vi.fn(),
}));
vi.mock("@/api/manage", async () => ({
    ...(await vi.importActual<typeof import("@/api/manage")>("@/api/manage")),
    getManageConfig: async () => ({InfrastructureAllowed: true, MaxFlagAttempts: null}),
    getManageLifecycle: async () => ({Status: manager.status, JoinPolicy: 0, FinishAt: null}),
    getManageScoring: async () => ({ForceEventScoring: false}),
}));
vi.mock("@/api/manageLabs", () => ({getManageLabs: async () => ({})}));
vi.mock("@/api/manageStages", () => ({getManageStages: async () => []}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1"}, canManage: manager.canManage})}));

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const attachment = (n: number, extra: Partial<EventExerciseAttachment> = {}) => ({ID: ID(n), ExerciseName: `Set ${n}`, ExerciseID: `x${n}`, VersionNumber: 1, LatestVersionNumber: 1,
    UpdateAvailable: false, Status: 0, Revision: 0, Resources: null, ChallengeCount: 1, VariantCount: 1, HasAttempts: false, FlagsRepeat: null, AvgDifficulty: null, TaskCount: null, TaskNames: [], ...extra}) as unknown as EventExerciseAttachment;
const sets = [attachment(1), attachment(2, {HasAttempts: true}), attachment(3)].map(item => ({attachment: item, challenges: []}));
vi.mock("./useBoardSets", async () => ({
    ...(await vi.importActual<object>("./useBoardSets")),
    useBoardSets: () => ({attachments: {data: sets.map(set => set.attachment)}, groups: {data: []}, sets: {data: sets}, pending: false, failed: false, error: null,
        retry: vi.fn(), refreshSets: vi.fn(), refreshAll: vi.fn()}),
}));
vi.mock("./useBoardMutations", () => ({useBoardMutations: () => ({saveShowing: api.showing, setHintsEnabled: vi.fn(), setMaxFlagAttempts: vi.fn()})}));
vi.mock("./ResourcePlanSummary", () => ({ResourcePlanSummary: () => null}));
vi.mock("./TaskRow", async () => ({...(await vi.importActual<object>("./TaskRow")), TaskRow: () => null, HintMark: () => null}));

import {ExerciseAttachments} from "./ExerciseAttachments";

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => {cleanup(); vi.resetAllMocks(); manager.canManage = true; manager.status = "not_published";});

const ok = (ids: string[]) => ({Changed: ids.length, Skipped: 0, Results: ids.map(id => ({ID: id, Changed: true}))});
function setup() {
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ExerciseAttachments /></QueryClientProvider>);
}
async function selectAll() {
    setup();
    await screen.findByRole("button", {name: "Set 1"});
    fireEvent.click(screen.getByRole("checkbox", {name: "Вибрати всі рядки сторінки"}));
    return screen.getByRole("region", {name: "Вибрані рядки"});
}

describe("bulk actions on the event's tasks", () => {
    it("selects rows one by one, shows «select all» as indeterminate, then selects every set", async () => {
        setup();
        await screen.findByRole("button", {name: "Set 1"});
        const all = screen.getByRole("checkbox", {name: "Вибрати всі рядки сторінки"}) as HTMLInputElement;
        expect(screen.queryByRole("region", {name: "Вибрані рядки"})).toBeNull();
        fireEvent.click(screen.getByRole("checkbox", {name: "Вибрати «Set 1»"}));
        expect(all.indeterminate).toBe(true);
        expect(screen.getByText("Вибрано: 1")).toBeTruthy();
        fireEvent.click(all);
        expect(all.checked).toBe(true);
        expect(all.indeterminate).toBe(false);
        expect(screen.getByText("Вибрано: 3")).toBeTruthy();
        fireEvent.click(all);
        expect(screen.queryByRole("region", {name: "Вибрані рядки"})).toBeNull();
    });

    it("sets when every selected module shows, in one operation", async () => {
        api.showing.mockResolvedValue(undefined);
        const bar = await selectAll();
        fireEvent.click(within(bar).getByRole("button", {name: "Показ"}));
        const dialog = await screen.findByRole("dialog", {name: "Показ модулів"});
        expect(api.showing).not.toHaveBeenCalled();
        await act(async () => {fireEvent.click(within(dialog).getByRole("button", {name: "Зберегти"}));});
        expect(api.showing).toHaveBeenCalledTimes(1);
        expect(api.showing).toHaveBeenCalledWith([ID(1), ID(2), ID(3)], {OpenMode: 0, OpenAt: null, OpenAfterSeconds: null, CloseAt: null, CloseAfterSeconds: null});
    });

    it("applies one scoring to every selected set from the scoring dialog", async () => {
        api.scoring.mockImplementation(async (_: string, ids: string[]) => ok(ids));
        api.board.mockResolvedValue([]);
        const bar = await selectAll();
        fireEvent.click(within(bar).getByRole("button", {name: "Система оцінювання…"}));
        const dialog = await screen.findByRole("dialog", {name: "Система оцінювання для 3 модулів"});
        await act(async () => {fireEvent.click(within(dialog).getByRole("button", {name: "Застосувати"}));});
        expect(api.scoring).toHaveBeenCalledWith("e1", [ID(1), ID(2), ID(3)], null);
        expect(await within(bar).findByText("Змінено 3. Пропущено 0.")).toBeTruthy();
    });

    it("asks before removing, names the count and lists the sets teams already answered", async () => {
        api.detach.mockImplementation(async (_: string, ids: string[]) => ok(ids));
        api.attachments.mockResolvedValue([]);
        const bar = await selectAll();
        fireEvent.click(within(bar).getByRole("button", {name: /Прибрати із заходу/}));
        expect(screen.getByText("Прибрати 3 модулі із заходу?")).toBeTruthy();
        const attempted = document.querySelector("[data-bulk-attempted]")!;
        expect(attempted.textContent).toContain("їхні результати буде втрачено");
        expect(within(attempted as HTMLElement).getAllByRole("listitem").map(item => item.textContent)).toEqual(["Set 2"]);
        expect(api.detach).not.toHaveBeenCalled();
        await act(async () => {fireEvent.click(screen.getByRole("button", {name: "Прибрати"}));});
        await waitFor(() => expect(api.detach).toHaveBeenCalledWith("e1", [ID(1), ID(2), ID(3)], true));
    });

    it("shows a viewer no checkboxes and no bar", async () => {
        manager.canManage = false;
        setup();
        await screen.findByRole("button", {name: "Set 1"});
        expect(screen.queryByRole("checkbox")).toBeNull();
        expect(screen.queryByRole("region", {name: "Вибрані рядки"})).toBeNull();
    });
});

it("rejects a minimum over 100 percent without sending scoring writes", async () => {
    const bar = await selectAll(); fireEvent.click(within(bar).getByRole("button", {name: "Система оцінювання…"}));
    const dialog = await screen.findByRole("dialog", {name: "Система оцінювання для 3 модулів"});
    fireEvent.pointerDown(within(dialog).getByRole("button", {name: "Оцінювання завдання"}), {button: 0, ctrlKey: false});
    fireEvent.click(screen.getByRole("menuitemradio", {name: "Динамічні"}));
    const min = within(dialog).getByRole("spinbutton", {name: /^Мінімум, %/}) as HTMLInputElement;
    expect(min.value).toBe("20"); expect(min.max).toBe("100");
    fireEvent.change(min, {target: {value: "101"}});
    expect(within(dialog).getByText("Ціле число від 0 до 100.")).toBeTruthy();
    const apply = within(dialog).getByRole("button", {name: "Застосувати"});
    expect(apply).toHaveProperty("disabled", true); fireEvent.click(apply); expect(api.scoring).not.toHaveBeenCalled();
});

it("asks before changing the scoring of a started event", async () => {
    manager.status = "started";
    api.scoring.mockImplementation(async (_: string, ids: string[]) => ok(ids));
    api.board.mockResolvedValue([]);
    const bar = await selectAll(); fireEvent.click(within(bar).getByRole("button", {name: "Система оцінювання…"}));
    const dialog = await screen.findByRole("dialog", {name: "Система оцінювання для 3 модулів"});
    fireEvent.click(within(dialog).getByRole("button", {name: "Застосувати"}));
    expect(api.scoring).not.toHaveBeenCalled();
    await act(async () => {fireEvent.click(within(screen.getByRole("alertdialog", {name: "Змінити оцінювання?"})).getByRole("button", {name: "Змінити"}));});
    expect(api.scoring).toHaveBeenCalledWith("e1", [ID(1), ID(2), ID(3)], null);
});
