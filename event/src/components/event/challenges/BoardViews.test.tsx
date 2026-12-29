// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {bigTaskSchema, blockingSchema, challengeSchema, type OwnChallenge} from "@/api/participantChallenges";

vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}}), EventVpnProvider: ({children}: {children: React.ReactNode}) => children}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));

const {Board} = await import("./ChallengesBoard");

beforeEach(() => { window.history.replaceState(null, "", "/challenges"); window.sessionStorage.clear(); });
afterEach(cleanup);

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const question = (n: number, exercise: number, extra: Partial<OwnChallenge> = {}): OwnChallenge => challengeSchema.parse({
    ID: uuid(900 + n), EventChallengeID: uuid(n), EventExerciseID: uuid(700 + exercise),
    Snapshot: {name: `Question ${n}`, difficulty: "easy"}, Readiness: 2, SolvedAt: null, Points: 100, Order: n, ModuleName: "Old module", ...extra,
});
const bigTasks = [1, 2].map(n => bigTaskSchema.parse({ID: uuid(700 + n), Name: `Big ${n}`, Order: n, State: "open", Reason: "", Solved: 0, Total: null}));
const board = (view?: "list" | "tiles", challenges = [question(1, 1), question(2, 1), question(3, 2)]) => render(<QueryClientProvider client={new QueryClient()}>
    <Board view={view} bigTasks={bigTasks} eventID="e" mode="participant" challenges={challenges} teamMode finished={false} showDifficulty showHints onRefresh={() => {}} />
</QueryClientProvider>);

describe("pages that block", () => {
    const board2 = (blocking: unknown[], challenges: OwnChallenge[] = []) => render(<QueryClientProvider client={new QueryClient()}>
        <Board blocking={blocking.map(item => blockingSchema.parse(item))} eventID="e" mode="participant" challenges={challenges} teamMode finished={false} showDifficulty showHints onRefresh={() => {}} />
    </QueryClientProvider>);
    it("leaves one centred line for each item that holds the tasks, with the way to it", () => {
        board2([{Kind: "form", Title: "Pledge", Blocks: ["challenge.view"]}, {Kind: "page", Slug: "rules", Title: "Rules", Blocks: ["challenge.view", "challenge.submit"]}]);
        expect(screen.getByRole("link", {name: "Pledge"}).getAttribute("href")).toBe("/forms");
        expect(screen.getByRole("link", {name: "Rules"}).getAttribute("href")).toBe("/rules");
        expect(document.querySelector(".event-bigtasks, .ib-board, .ib-empty")).toBeNull();
    });
    it("keeps the usual empty board when nothing holds the tasks", () => {
        board2([{Kind: "page", Slug: "rules", Title: "Rules", Blocks: ["challenge.submit"]}]);
        expect(screen.queryByRole("link", {name: "Rules"})).toBeNull();
    });
});

describe("the two views of the board", () => {
    it("shows the modules alone as the first level of the default view, under the page name, with no points or place", () => {
        board();
        expect([...document.querySelectorAll(".event-modules__name")].map(node => node.textContent)).toEqual(["Big 1", "Big 2"]);
        expect(document.querySelector(".event-task")).toBeNull();
        expect(screen.queryByRole("button", {name: /Question/})).toBeNull();
        expect(screen.getByRole("heading", {level: 1}).textContent).toBe("Завдання");
        expect(screen.getByRole("heading", {level: 1}).className).toBe("ib-page-header__title");
        expect(document.querySelector(".event-board-stats")).toBeNull();
        expect(document.querySelector(".ib-board")).toBeNull();
    });
    it("shows the tiles when the organizer chose them", () => {
        board("tiles");
        expect(document.querySelector(".ib-board")).not.toBeNull();
        expect(document.querySelector(".event-task")).toBeNull();
    });
    it("puts the tiles under their modules, in the order of the list, the tasks in the author's order", () => {
        board("tiles", [question(3, 2), question(2, 1), question(1, 1, {ModuleName: "Web"})]);
        expect([...document.querySelectorAll(".ib-board h3")].map(node => node.textContent)).toEqual(["Big 1", "Big 2"]);
        expect([...document.querySelectorAll(".ib-board section")].map(section => [...section.querySelectorAll(".ib-tile__name")].map(node => node.textContent))).toEqual([["Question 1", "Question 2"], ["Question 3"]]);
    });
    it("ignores a group from an old link that the board no longer has", () => {
        window.history.replaceState(null, "", "/challenges?group=gone");
        board("tiles");
        expect(document.querySelectorAll(".ib-board h3").length).toBe(2);
    });
    it("shows no group names in the list view", () => {
        board();
        expect(document.body.textContent).not.toContain("Old group");
    });
    it("opens a module with its own tasks only, leads back to the modules", async () => {
        board();
        fireEvent.click(screen.getByRole("button", {name: /Big 2/}));
        expect(window.location.pathname).toBe("/challenges/big-2-00000702");
        expect([...document.querySelectorAll(".event-task__bar h2")].map(node => node.textContent)).toEqual(["Big 2"]);
        expect(screen.queryByRole("button", {name: /Question 1/})).toBeNull();
        expect(document.activeElement?.textContent).toBe("Big 2");
        fireEvent.click(screen.getByRole("button", {name: "Завдання"}));
        expect(document.querySelector(".event-task")).toBeNull();
        expect(document.activeElement?.textContent).toContain("Big 2");
        await waitFor(() => expect(window.location.pathname).toBe("/challenges"));
    });
    it("is the list at /challenges, whatever was looked at before", () => {
        window.sessionStorage.setItem("event-tasks-place:e:participant", JSON.stringify({task: uuid(701), q: uuid(2)}));
        board();
        expect(document.querySelector(".event-task")).toBeNull();
        expect(window.location.pathname).toBe("/challenges");
    });
    it("opens the module of a task named alone in the address, on that task", () => {
        window.history.replaceState(null, "", "/challenges/00000702/00000003");
        board();
        expect(document.querySelector('[aria-current="true"]')?.textContent).toContain("Question 3");
        expect(document.querySelector(".event-task")?.getAttribute("data-pane")).toBe("question");
    });
    it("shows the list of the tasks of a module named in the address, without the other modules", () => {
        window.history.replaceState(null, "", "/challenges/00000702");
        board();
        expect(document.querySelector('[aria-current="true"]')?.textContent).toContain("Question 3");
        expect(document.querySelector(".event-task")?.getAttribute("data-pane")).toBe("list");
        expect(document.body.textContent).not.toContain("Big 1");
    });
    it("lists the only module of an event too: it opens from the list", () => {
        window.history.replaceState(null, "", "/challenges");
        render(<QueryClientProvider client={new QueryClient()}>
            <Board bigTasks={[bigTasks[0]]} eventID="e" mode="participant" challenges={[question(1, 1)]} teamMode finished={false} showDifficulty showHints onRefresh={() => {}} />
        </QueryClientProvider>);
        expect(document.querySelector(".event-task")).toBeNull();
    });
    it("leads to the next module after the last task of one", () => {
        window.history.replaceState(null, "", "/challenges/00000701");
        board("list", [question(1, 1, {SolvedAt: "2026-10-01T10:00:00Z"}), question(3, 2)]);
        fireEvent.click(screen.getByRole("button", {name: "Наступний модуль"}));
        expect([...document.querySelectorAll(".event-task__bar h2")].map(node => node.textContent)).toEqual(["Big 2"]);
    });
    it("names no points anywhere when no task gives them", () => {
        window.history.replaceState(null, "", "/challenges/00000701");
        board("list", [question(1, 1, {Points: 0}), question(3, 2, {Points: 0})]);
        expect(document.body.textContent).not.toMatch(/бал/);
        expect([...document.querySelectorAll(".event-task__pts")].map(node => node.textContent)).toEqual([""]);
    });
});
