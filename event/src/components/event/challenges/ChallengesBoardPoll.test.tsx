// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {challengeSchema, ParticipantChallengeError} from "@/api/participantChallenges";

const held = vi.hoisted(() => ({items: [] as unknown[]}));
const state = vi.hoisted(() => ({board: vi.fn(), toast: vi.fn()}));
vi.mock("react-hot-toast", () => ({toast: {error: state.toast}, default: {error: state.toast}}));
vi.mock("@/api/participantChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/participantChallenges")>(), getOwnBoard: state.board}));
vi.mock("@/api/clientAuth", () => ({getCurrentUser: async () => ({ID: "u1"}), getParticipation: async () => null}));
vi.mock("@/api/manage", async importOriginal => ({...await importOriginal<typeof import("@/api/manage")>(), getManageAccess: async () => ({CanManage: false})}));
vi.mock("@/api/moderatorsBoard", () => ({getModeratorsBoard: async () => []}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}}), EventVpnProvider: ({children}: {children: React.ReactNode}) => children}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));
vi.mock("@/components/event/EventCountdown", () => ({EventCountdown: () => null, CountdownClock: () => null}));
vi.mock("@/components/event/ParticipantShell", () => ({useParticipantContext: () => ({
    event: {EventID: "e", Name: "Захід", Participation: 1, StartTime: "2026-01-01T00:00:00Z", FinishTime: null, Status: 2},
    participantInfo: {BoardView: "tiles", Blocking: held.items}, ownTeam: {ID: "t", Admitted: true, Formed: true, MemberCount: 2},
})}));
vi.mock("@/components/event/GuestShell", () => ({useGuestEvent: () => null}));
vi.mock("@/components/event/PrivateEventBootstrap", () => ({usePrivateEvent: () => null}));

const {ChallengesBoard} = await import("./ChallengesBoard");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const board = {
    Challenges: [challengeSchema.parse({ID: uuid(901), EventChallengeID: uuid(1), Snapshot: {name: "Завдання 1", difficulty: "easy"}, Readiness: 2, SolvedAt: null, Points: 100, Order: 1, ModuleName: "Група"})],
    Stages: [], ServerNow: "2026-10-01T10:00:00Z", CurrentStage: null, NextOpensAt: null, NextChangeAt: null,
};

beforeEach(() => { HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); }; });
afterEach(() => { cleanup(); vi.clearAllMocks(); held.items = []; });

function view() {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><ChallengesBoard /></QueryClientProvider>);
    return client;
}

it("a refused board is not an error: the participation is read again", async () => {
    state.board.mockRejectedValue(new ParticipantChallengeError(409, 71340));
    const client = view();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({queryKey: ["event-participant-info"]}));
    expect(screen.queryByText("Не вдалося завантажити завдання")).toBeNull();
});

it("shows the load error only on a first load that failed", async () => {
    state.board.mockRejectedValue(new Error("down"));
    view();
    await screen.findByText("Не вдалося завантажити завдання");
    expect(state.toast).not.toHaveBeenCalled();
});

it("keeps the board and toasts when a background poll fails", async () => {
    state.board.mockResolvedValueOnce(board);
    const client = view();
    await screen.findByText("Завдання 1", {selector: ".ib-tile__name"});
    state.board.mockRejectedValue(new Error("down"));
    await client.refetchQueries({queryKey: ["event-own-challenges", "e"]});
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith("Не вдалося оновити завдання", {id: "event-challenges-refresh"}));
    expect(screen.getByText("Завдання 1", {selector: ".ib-tile__name"})).toBeTruthy();
    expect(document.querySelector("[data-load-error]")).toBeNull();
});

 it("shows no points and no place on the participant board", async () => {
    state.board.mockResolvedValue({...board, Challenges: [{...board.Challenges[0], SolvedAt: "2026-10-01T10:00:00Z", Points: 100, AwardedPoints: 75}]});
    view();
    await screen.findAllByText("Завдання 1");
    expect(document.querySelector(".ib-page-header__sub")).toBeNull();
    expect(document.querySelector(".event-board-stats")).toBeNull();
});

it("asks no board while a page holds the tasks and says so at once", () => {
    held.items = [{Kind: "page", ID: "", Slug: "rules", Title: "Правила", Blocks: ["challenge.view"]}];
    view();
    expect(screen.getByRole("link", {name: "Відкрити «Правила»"})).toBeTruthy();
    expect(screen.queryByText("Завдання 1")).toBeNull();
    expect(state.board).not.toHaveBeenCalled();
});
