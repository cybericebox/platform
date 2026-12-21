// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {bigTaskSchema, blockingSchema, challengeSchema, type OwnChallenge} from "@/api/participantChallenges";

vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}}), EventVpnProvider: ({children}: {children: React.ReactNode}) => children}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));

const {Board} = await import("./ChallengesBoard");

beforeEach(() => { window.history.replaceState(null, "", "/challenges"); });
afterEach(cleanup);

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const question = (n: number, exercise: number, extra: Partial<OwnChallenge> = {}): OwnChallenge => challengeSchema.parse({
    ID: uuid(900 + n), EventChallengeID: uuid(n), EventExerciseID: uuid(700 + exercise),
    Snapshot: {name: `Question ${n}`, difficulty: "easy"}, Readiness: 2, SolvedAt: null, Points: 100, Order: n, GroupID: uuid(500), GroupName: "Old group", GroupOrder: 1, ...extra,
});
const bigTasks = [1, 2].map(n => bigTaskSchema.parse({ID: uuid(700 + n), Name: `Big ${n}`, Order: n, State: "open", Reason: "", Solved: 0, Total: null}));
const board = (view?: "list" | "tiles", challenges = [question(1, 1), question(2, 1), question(3, 2)]) => render(<QueryClientProvider client={new QueryClient()}>
    <Board view={view} bigTasks={bigTasks} eventID="e" mode="participant" challenges={challenges} teamMode finished={false} showDifficulty showHints onRefresh={() => {}} />
</QueryClientProvider>);

const names = () => [...document.querySelectorAll(".event-task__name")].map(node => node.textContent);

describe("a page that blocks the tasks", () => {
    it("leaves one centred line with the way to it, and nothing else", () => {
        render(<QueryClientProvider client={new QueryClient()}>
            <Board blocking={blockingSchema.parse({Kind: "form", Title: "Pledge", Blocks: ["tasks"]})} eventID="e" mode="participant" challenges={[]} teamMode finished={false} showDifficulty showHints onRefresh={() => {}} />
        </QueryClientProvider>);
        const link = screen.getByRole("link", {name: "Pledge"});
        expect(link.getAttribute("href")).toBe("/forms");
        expect(link.parentElement?.textContent).toBe("Спершу підтвердьте: Pledge");
        expect(document.querySelector(".event-bigtasks, .ib-board, .ib-empty")).toBeNull();
    });
    it("keeps the usual empty board when the block does not hold the tasks", () => {
        render(<QueryClientProvider client={new QueryClient()}>
            <Board blocking={blockingSchema.parse({Kind: "page", Slug: "rules", Title: "Rules", Blocks: ["answers"]})} eventID="e" mode="participant" challenges={[]} teamMode finished={false} showDifficulty showHints onRefresh={() => {}} />
        </QueryClientProvider>);
        expect(screen.queryByRole("link", {name: "Rules"})).toBeNull();
    });
});

describe("the two views of the board", () => {
    it("shows the big tasks as the default view, with no visible title, points or place", () => {
        board();
        expect(screen.getAllByRole("heading", {level: 2}).map(heading => heading.textContent)).toEqual(["Big 1", "Big 2"]);
        expect(screen.getByRole("heading", {level: 1}).className).toContain("ib-sr");
        expect(document.querySelector(".event-board-stats")).toBeNull();
        expect(document.querySelector(".ib-board")).toBeNull();
    });
    it("shows the tiles when the organizer chose them", () => {
        board("tiles");
        expect(document.querySelector(".ib-board")).not.toBeNull();
        expect(document.querySelector(".event-bigtasks")).toBeNull();
    });
    it("opens a big task into its questions, keeps it in the address and goes back", () => {
        board();
        fireEvent.click(screen.getByRole("link", {name: /Big 1/}));
        expect(window.location.search).toBe(`?task=${uuid(701)}`);
        expect(names()).toEqual(["Question 1", "Question 2"]);
        fireEvent.click(document.querySelector(".event-task__back")!);
        expect(window.location.search).toBe("");
        expect(document.querySelector(".event-bigtasks")).not.toBeNull();
    });
    it("opens the task named in the address on arrival", () => {
        window.history.replaceState(null, "", `/challenges?task=${uuid(702)}`);
        board();
        expect(names()).toEqual(["Question 3"]);
    });
});
