// @vitest-environment jsdom
import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {challengeSchema, type BoardStage, type OwnChallenge} from "@/api/participantChallenges";

vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}}), EventVpnProvider: ({children}: {children: React.ReactNode}) => children}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));

const {Board} = await import("./ChallengesBoard");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
beforeEach(() => {window.history.replaceState(null, "", "/challenges");});
afterEach(cleanup);

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const open: BoardStage = {ID: uuid(1), Name: "Другий", OpensAt: "2026-10-01T10:00:00Z", ClosesAt: "2026-10-01T12:00:00Z", State: "open"};
const closed: BoardStage = {ID: uuid(2), Name: "Перший", OpensAt: "2026-10-01T08:00:00Z", ClosesAt: "2026-10-01T10:00:00Z", State: "closed"};

function task(n: number, group: number, extra: Partial<OwnChallenge> = {}): OwnChallenge {
    return challengeSchema.parse({
        ID: uuid(900 + n), EventChallengeID: uuid(n), Snapshot: {name: `Завдання ${n}`, difficulty: "easy"}, Readiness: 2, SolvedAt: null,
        Points: 100, Order: n, EventExerciseID: uuid(600 + group), ModuleName: `Модуль ${group}`, ...extra,
    });
}

function renderBoard(challenges: OwnChallenge[], stages: BoardStage[], nextOpensAt: string | null = null) {
    return render(<QueryClientProvider client={new QueryClient()}>
        <Board view="tiles" eventID="e" mode="participant" challenges={challenges} stages={stages} nextOpensAt={nextOpensAt} teamMode finished={false} showDifficulty showHints onRefresh={() => {}} />
    </QueryClientProvider>);
}
const names = () => screen.queryAllByRole("button").map(button => button.getAttribute("data-challenge-id") ? button.querySelector(".ib-tile__name")?.textContent : null).filter(Boolean);
// The status is a select at the head of the board.
const openStatus = () => fireEvent.pointerDown(screen.getByRole("button", {name: "Статус"}), {button: 0, ctrlKey: false});
async function status(label: string) {
    openStatus();
    fireEvent.click(await screen.findByRole("menuitemradio", {name: label}));
}

describe("the board filters", () => {
    const tasks = [task(1, 1), task(2, 1, {StageID: open.ID}), task(3, 2, {StageID: closed.ID, Closed: true}), task(4, 2, {StageID: closed.ID, Closed: true, SolvedAt: "2026-10-01T09:00:00Z"})];

    it("defaults to 'All'; 'Open' narrows to open tasks. One status select, no 'Active' toggle", async () => {
        renderBoard(tasks, [closed, open]);
        expect(screen.getByRole("button", {name: "Статус"}).textContent).toContain("Усі");
        expect(names()).toEqual(["Завдання 1", "Завдання 2", "Завдання 3", "Завдання 4"]);
        await status("Відкриті");
        openStatus();
        expect((await screen.findAllByRole("menuitemradio")).map(b => b.textContent)).toEqual(["Усі", "Відкриті", "Розвʼязані", "Закриті"]);
        fireEvent.keyDown(screen.getByRole("menu"), {key: "Escape"});
        expect(screen.queryByRole("group", {name: "Показати"})).toBeNull();
        expect(names()).toEqual(["Завдання 1", "Завдання 2"]);
        // the module with nothing to show vanishes
        expect(screen.queryByRole("region", {name: "Модуль 2"})).toBeNull();
        expect(screen.getByRole("region", {name: "Модуль 1"})).toBeTruthy();
    });

    it("'Closed' shows the closed stage's tasks, 'All' everything, and the choice lives in the URL", async () => {
        renderBoard(tasks, [closed, open]);
        await status("Закриті");
        expect(names()).toEqual(["Завдання 3"]);
        expect(window.location.search).toContain("status=closed");
        await status("Усі");
        expect(names()).toEqual(["Завдання 1", "Завдання 2", "Завдання 3", "Завдання 4"]);
        expect(document.querySelectorAll(".ib-tile[aria-label*=\"закрито\"]").length).toBe(2);
        expect(window.location.search).not.toContain("status");
        await status("Відкриті");
        expect(window.location.search).toContain("status=open");
    });

    it("starts from the URL: a stored link opens the same view", () => {
        window.history.replaceState(null, "", "/challenges?status=closed");
        renderBoard(tasks, [closed, open]);
        expect(names()).toEqual(["Завдання 3"]);
    });

    it("hides the stage filter on an event without stages", () => {
        renderBoard([task(1, 1), task(2, 1)], []);
        expect(screen.queryByRole("button", {name: "Частина"})).toBeNull();
        expect(screen.getByRole("button", {name: "Статус"})).toBeTruthy();
        expect(names()).toEqual(["Завдання 1", "Завдання 2"]);
    });

    it("during a break with nothing active shows the break message in the centered empty state, and 'All' still works", async () => {
        renderBoard([task(3, 2, {StageID: closed.ID, Closed: true})], [closed], "2026-10-01T10:30:00Z");
        await status("Відкриті");
        expect(screen.getByText(/^Перерва до \d{2}:\d{2}\. Завдання наступної частини зʼявляться після її завершення\.$/)).toBeTruthy();
        expect(document.querySelector("[data-empty-state]")).toBeTruthy();
        await status("Усі");
        expect(names()).toEqual(["Завдання 3"]);
    });

    it("an empty filter result says so and offers a reset", () => {
        renderBoard(tasks, [closed, open]);
        window.history.replaceState(null, "", "/challenges?status=solved&stage=" + open.ID);
        cleanup();
        renderBoard(tasks, [closed, open]);
        expect(screen.getByText("Завдань не знайдено")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Скинути фільтри"}));
        expect(names()).toEqual(["Завдання 1", "Завдання 2", "Завдання 3", "Завдання 4"]);
    });
});


it("keeps ended-stage history in all/closed views and excludes it from open despite an unresolved ready Lab", async () => {
    const ended = task(7, 1, {StageID: closed.ID, Closed: false});
    const solvedHistory = task(8, 1, {StageID: closed.ID, Closed: false, SolvedAt: "2026-10-01T09:00:00Z", AwardedPoints: 37});
    renderBoard([ended, solvedHistory], [closed]);
    expect(names()).toEqual(["Завдання 7", "Завдання 8"]);
    await status("Відкриті"); expect(names()).toEqual([]);
    await status("Закриті"); expect(names()).toEqual(["Завдання 7"]);
    await status("Розвʼязані"); expect(names()).toEqual(["Завдання 8"]);
    await status("Усі"); expect(names()).toEqual(["Завдання 7", "Завдання 8"]);
});

it("shows Closed only for an actual unsolved closed task and has no task search or view toggle", () => {
    renderBoard([task(1, 1), task(2, 1, {SolvedAt: "2026-10-01T09:00:00Z", Closed: true})], []);
    expect(screen.queryByRole("button", {name: "Закриті"})).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", {name: "Рейка"})).toBeNull();
});
it("opens an old link that names a group as the whole board, without a group control", () => {
    window.history.replaceState(null, "", `/challenges?group=${uuid(501)}&category=${uuid(502)}`);
    renderBoard([task(1, 1), task(2, 2)], []);
    expect(names()).toEqual(["Завдання 1", "Завдання 2"]);
    expect(screen.queryByRole("button", {name: "Група"})).toBeNull();
});
it("keeps a fully solved module's name and count, with no tiles, under Open", async () => {
    renderBoard([task(1, 1, {SolvedAt: "2026-10-01T09:00:00Z", AwardedPoints: 75}), task(2, 1, {SolvedAt: "2026-10-01T09:30:00Z", AwardedPoints: 50}), task(3, 2)], []);
    await status("Відкриті");
    const done=screen.getByRole("region",{name:"Модуль 1"});
    expect(done.textContent).toBe("Модуль 1Розвʼязано 2 з 2125 з 200 балів"); expect(done.querySelector(".ib-tiles")).toBeNull();
    expect(names()).toEqual(["Завдання 3"]);
});
