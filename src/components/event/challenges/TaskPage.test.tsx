// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {bigTaskSchema, challengeSchema, type OwnChallenge} from "@/api/participantChallenges";

vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}}), EventVpnProvider: ({children}: {children: React.ReactNode}) => children}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));

const {Board} = await import("./ChallengesBoard");

beforeEach(() => { window.history.replaceState(null, "", "/challenges"); });
afterEach(cleanup);

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const description = {root: {type: "root", children: [{type: "paragraph", children: [{type: "text", text: "Which file is it?"}]}]}};
const question = (n: number, extra: Partial<OwnChallenge> = {}): OwnChallenge => challengeSchema.parse({
    ID: uuid(900 + n), EventChallengeID: uuid(n), EventExerciseID: uuid(701),
    Snapshot: {name: `Question ${n}`, difficulty: "easy", description}, Readiness: 2, SolvedAt: null, Points: n * 50, Order: n, GroupID: null, GroupName: "", GroupOrder: 0, ...extra,
});
function open(challenges: OwnChallenge[]) {
    window.history.replaceState(null, "", `/challenges?task=${uuid(701)}`);
    return render(<QueryClientProvider client={new QueryClient()}>
        <Board bigTasks={[bigTaskSchema.parse({ID: uuid(701), Name: "Night shift", State: "open"})]} eventID="e" mode="participant" challenges={challenges} teamMode finished={false} showDifficulty showHints onRefresh={() => {}} />
    </QueryClientProvider>);
}

describe("the page of a big task", () => {
    it("lists the questions with their points and a check on the solved ones", () => {
        open([question(1, {SolvedAt: "2026-10-01T10:00:00Z"}), question(2), question(3)]);
        const rows = [...document.querySelectorAll(".event-task__row")];
        expect(rows.map(row => row.querySelector(".event-task__pts")?.textContent)).toEqual(["50", "100", "150"]);
        expect(rows.map(row => !!row.querySelector(".event-task__ok"))).toEqual([true, false, false]);
    });
    it("opens the first open question in the page itself, not in a dialog, with no points of its own", () => {
        open([question(1, {SolvedAt: "2026-10-01T10:00:00Z"}), question(2), question(3)]);
        expect(document.querySelector("dialog[open]")).toBeNull();
        expect(screen.getByRole("heading", {level: 2, name: "Question 2"})).toBeTruthy();
        expect(screen.getByText("Which file is it?")).toBeTruthy();
        expect(document.querySelector(".ib-cmodal__meta")?.textContent).not.toContain("100");
        expect(document.querySelector(".ib-cmodal__close")).toBeNull();
        expect(screen.getByRole("textbox", {name: "Відповідь"})).toBeTruthy();
    });
    it("switches the question and keeps it in the address", () => {
        open([question(1), question(2)]);
        fireEvent.click(screen.getAllByRole("button", {name: /Question 2/})[0]);
        expect(screen.getByRole("heading", {level: 2, name: "Question 2"})).toBeTruthy();
        expect(window.location.search).toContain(`q=${uuid(2)}`);
        expect(document.querySelector(".event-task")?.getAttribute("data-pane")).toBe("question");
    });
    it("moves focus to the question heading when a question is chosen, and says the state in words", async () => {
        open([question(1, {SolvedAt: "2026-10-01T10:00:00Z"}), question(2)]);
        const rows = [...document.querySelectorAll<HTMLButtonElement>(".event-task__row")];
        expect(rows[0].textContent).toContain("Розвʼязано");
        expect(rows[1].textContent).not.toContain("Розвʼязано");
        fireEvent.click(rows[0]);
        await waitFor(() => expect(document.activeElement?.textContent).toBe("Question 1"));
    });
    it("returns from the list to the question it came from, with focus on its row", async () => {
        open([question(1), question(2)]);
        fireEvent.click(screen.getAllByRole("button", {name: /Question 2/})[0]);
        fireEvent.click(document.querySelector(".event-task__list-btn")!);
        expect(document.querySelector(".event-task")?.getAttribute("data-pane")).toBe("list");
        await waitFor(() => expect(document.activeElement?.className).toContain("event-task__row"));
        expect(document.activeElement?.getAttribute("aria-current")).toBe("true");
        expect(document.activeElement?.textContent).toContain("Question 2");
    });
    it("shows the reviewer's words under the answer field, in one line, and the waiting state otherwise", () => {
        open([question(1, {ReviewReturnReason: "Add the hash of the file"})]);
        expect(screen.getByText("Повернуто: Add the hash of the file")).toBeTruthy();
        cleanup();
        open([question(1, {ReviewPending: true})]);
        expect(screen.getByText("Відповідь на перевірці")).toBeTruthy();
        expect(screen.queryByText(/Повернуто/)).toBeNull();
    });
    it("says only how many attempts were made, under the answer field", () => {
        open([question(1, {MaxAttempts: 10, AttemptsLeft: 2})]);
        expect(screen.getByText("8 спроб")).toBeTruthy();
        expect(document.body.textContent).not.toContain("Залишилось");
    });
    it("shows no attempts line while the number is unknown", () => {
        open([question(1)]);
        expect(document.querySelector(".event-task__attempts")).toBeNull();
    });
});
