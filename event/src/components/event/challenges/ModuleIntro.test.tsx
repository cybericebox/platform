// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ownBoardSchema} from "@/api/participantChallenges";
import {fixtureChallenge} from "./fixtures/challengeFixture";
import {buildBigTasks, hasIntro} from "./bigTaskModel";
import {TaskPage} from "./TaskPage";

vi.mock("@/utils/origins", async original => ({...await original<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));
vi.mock("@/components/event/ParticipantPreview", () => ({useParticipantPreview: () => ({active: false})}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}})}));

const moduleID = "00000000-0000-4000-8000-0000000000e1";
const fileID = "00000000-0000-4000-8000-0000000000f1";
const question = {...fixtureChallenge, EventExerciseID: moduleID, Infrastructure: false, Lab: null, SolvedAt: null, Snapshot: {...fixtureChallenge.Snapshot, name: "First task"}};
const story = {root: {type: "root", children: [{type: "paragraph", children: [{type: "text", text: "The server was broken into."}]}]}};

function module(extra: Record<string, unknown>) {
    const board = ownBoardSchema.parse({ServerNow: "2026-10-08T12:00:00Z", Challenges: [question],
        BigTasks: [{ID: moduleID, Name: "Incident", State: "open", ...extra}]});
    return buildBigTasks(board.Challenges, board.BigTasks)[0];
}
const modal = {eventID: "event-a", mode: "participant" as const, teamMode: true, finished: false, showDifficulty: true, showHints: true, onAccepted: () => {}};
const open = (task: ReturnType<typeof module>) => render(<QueryClientProvider client={new QueryClient()}><TaskPage tasks={[task]} task={task} shown={new Set(task.challenges.map(item => item.EventChallengeID))} named stages={[]} modal={modal} onModule={() => {}} /></QueryClientProvider>);

afterEach(() => {window.history.replaceState(null, "", "/"); cleanup();});

describe("the intro of a module", () => {
    it("opens a module with a legend and files, and leads on to the first task", () => {
        const task = module({Story: story, Files: [{FileID: fileID, Name: "hosts.txt", Size: 12}]});
        open(task);
        expect(screen.getByRole("heading", {name: "Легенда"})).toBeTruthy();
        expect(screen.getByText("The server was broken into.")).toBeTruthy();
        expect(screen.getByRole("button", {name: /hosts\.txt/})).toBeTruthy();
        expect(screen.queryByRole("heading", {name: "First task"})).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: /First task/}));
        expect(screen.getByRole("heading", {name: "First task"})).toBeTruthy();
        expect(window.location.pathname).toContain(`/first-task-${question.EventChallengeID.slice(-8)}`);
    });

    it("shows a value of the lab the legend names as not there yet while no stand runs", () => {
        const named = {root: {type: "root", children: [{type: "paragraph", children: [{type: "text", text: "The server is at "}, {type: "variable", version: 1, varName: "server", formats: []}]}]}};
        const task = module({Story: named, StoryPlaceholders: [{key: "server", kind: "ip", ip_reference: "gateway", gateway: "gw", last_octet: 7}]});
        open(task);
        expect(document.querySelector('[data-event-variable="server"]')?.textContent).toBe("—");
    });

    it("does not exist without a legend, files and a stand: the first task opens at once", () => {
        const task = module({});
        expect(hasIntro(task)).toBe(false);
        open(task);
        expect(screen.getByRole("heading", {name: "First task"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Легенда"})).toBeNull();
    });
});
