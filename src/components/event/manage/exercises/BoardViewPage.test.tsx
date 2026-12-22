// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError, manageConfigInput, type ManageConfig} from "@/api/manage";
import type {EventExerciseAttachment} from "@/api/manageChallenges";
import {t} from "@/i18n/t";

const api = vi.hoisted(() => ({putManageConfig: vi.fn(), getManageConfig: vi.fn(), getOrder: vi.fn(), putOrder: vi.fn(), toast: vi.fn()}));
vi.mock("@/api/manage", async original => ({...await original<typeof import("@/api/manage")>(), putManageConfig: api.putManageConfig, getManageConfig: api.getManageConfig}));
vi.mock("@/api/manageChallenges", async original => ({...await original<typeof import("@/api/manageChallenges")>(), getEventExerciseOrder: api.getOrder, putEventExerciseOrder: api.putOrder}));
vi.mock("@/components/ui/toastApiError", () => ({toastFailure: api.toast}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1"}, canManage: true})}));
vi.mock("./ChallengeGroupsManager", () => ({ChallengeGroupsManager: () => <div data-testid="groups" />}));

const {BoardViewPage} = await import("./BoardViewPage");

const config: ManageConfig = {
    EventID: "e1", LabPolicy: null, Participation: 0, Registration: 0, ScoreboardVisibility: 0, ParticipantsVisibility: 0,
    PreviewDescription: "", PreviewPicture: "", MaxTeamSize: 3, MinTeamSize: null, MaxTeams: null, InfrastructureAllowed: true,
    AllowPseudonyms: false, ShowDifficulty: true, HintsDisabled: false, MaxChoiceAttempts: 1, HintChargeMode: "reward", MaxFlagAttempts: null,
    TaskRevealMode: "all_ready", ShowStartCountdown: true, ShowFinishCountdown: true, FinishCountdownMinutes: 10, FinishCountdownMode: "before_end",
    Theme: {Brand: "#112233", Accent: "", AccentLight: "#112233", AccentDark: "#112233", AccentLive: "#112233", Version: 1}, BoardView: "list", UpdatedAt: "",
};
const attachment = (ID: string, ExerciseName: string, SortOrder: number, extra: Partial<EventExerciseAttachment> = {}) =>
    ({ID, ExerciseName, SortOrder, Status: 0, DetachedAt: null, SupersededAt: null, CreatedAt: "2026-10-01T00:00:00Z", OpenMode: 0, OpenAt: null, CloseAt: null, After: null, ...extra}) as EventExerciseAttachment;

function renderPage(attachments = [attachment("a2", "Мережі", 1), attachment("a1", "Веб", 0), attachment("old", "Прибране", 2, {DetachedAt: "2026-10-02T00:00:00Z"})]) {
    const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity}}});
    client.setQueryData(["event-management-config", "e1"], config);
    client.setQueryData(["event-exercise-attachments", "e1", "order"], {Items: attachments, Version: '"1"'});
    api.getOrder.mockResolvedValue({Items: attachments, Version: '"1"'});
    api.getManageConfig.mockResolvedValue(config);
    render(<QueryClientProvider client={client}><BoardViewPage /></QueryClientProvider>);
}
const radio = (view: "list" | "tiles") => screen.getByRole("radio", {name: new RegExp(t(`manage.boardView.${view}`))}) as HTMLInputElement;
const rows = () => [...document.querySelectorAll(".event-board-order__task strong")].map(node => node.textContent);

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

describe("the board view choice", () => {
    it("shows the choice at once, keeps both options enabled and saves the view with the rest of the config", async () => {
        api.putManageConfig.mockReturnValue(new Promise(() => {}));
        renderPage();
        expect(radio("list").checked).toBe(true);
        fireEvent.click(radio("tiles"));
        await waitFor(() => expect(radio("tiles").checked).toBe(true));
        expect(screen.getByTestId("groups")).toBeTruthy();
        expect(radio("list").disabled).toBe(false);
        await waitFor(() => expect(api.putManageConfig).toHaveBeenCalledWith("e1", {...manageConfigInput(config), BoardView: "tiles"}));
    });

    it("goes back to the server's view when the save fails", async () => {
        api.putManageConfig.mockRejectedValue(new Error("no"));
        renderPage();
        fireEvent.click(radio("tiles"));
        await waitFor(() => expect(api.toast).toHaveBeenCalled());
        await waitFor(() => expect(radio("list").checked).toBe(true));
    });

    it("is not sent by the other settings, so they cannot put an old view back", () => {
        expect(manageConfigInput(config)).not.toHaveProperty("BoardView");
    });
});

describe("the order of the big tasks in the list view", () => {
    it("lists the attached tasks in their order, without groups", () => {
        renderPage();
        expect(rows()).toEqual(["Веб", "Мережі"]);
        expect(screen.queryByTestId("groups")).toBeNull();
    });

    const down = (name: string) => screen.getByRole("button", {name: new RegExp(`Опустити.*${name}`)}) as HTMLButtonElement;
    const two = () => [attachment("a1", "Веб", 0), attachment("a2", "Мережі", 1)];

    it("moves a task at once and writes the whole order in one request, the next one with the new version", async () => {
        api.putOrder.mockResolvedValueOnce('"2"').mockResolvedValueOnce('"3"');
        renderPage(two());
        fireEvent.click(down("Веб"));
        await waitFor(() => expect(rows()).toEqual(["Мережі", "Веб"]));
        await waitFor(() => expect(api.putOrder).toHaveBeenCalledWith("e1", ["a2", "a1"], '"1"'));
        fireEvent.click(down("Мережі"));
        await waitFor(() => expect(api.putOrder).toHaveBeenLastCalledWith("e1", ["a1", "a2"], '"2"'));
        expect(api.putOrder).toHaveBeenCalledTimes(2);
    });

    it("keeps the arrows usable during a pending write and drops what waited on a failed one", async () => {
        let fail: (error: Error) => void = () => {};
        api.putOrder.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
        renderPage(two());
        fireEvent.click(down("Веб"));
        await waitFor(() => expect(rows()).toEqual(["Мережі", "Веб"]));
        expect(down("Мережі").disabled).toBe(false);
        fireEvent.click(down("Мережі"));
        await waitFor(() => expect(rows()).toEqual(["Веб", "Мережі"]));
        fail(new Error("no"));
        await waitFor(() => expect(api.toast).toHaveBeenCalledWith(expect.any(Error), t("manage.boardView.orderFailed")));
        expect(api.putOrder).toHaveBeenCalledTimes(1);
    });

    it("reads the list again and says so when the tasks changed meanwhile", async () => {
        api.putOrder.mockRejectedValue(new ManageApiError(409, 1103));
        renderPage(two());
        api.getOrder.mockResolvedValue({Items: [...two(), attachment("a3", "Архів", 2)], Version: '"9"'});
        fireEvent.click(down("Веб"));
        await waitFor(() => expect(api.toast).toHaveBeenCalledWith(expect.any(ManageApiError), t("manage.boardView.orderChanged")));
        await waitFor(() => expect(rows()).toEqual(["Веб", "Мережі", "Архів"]));
    });
});
