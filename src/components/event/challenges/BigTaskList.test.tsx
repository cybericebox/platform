// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {bigTaskSchema, blockingSchema, type BigTaskInfo, type OwnChallenge} from "@/api/participantChallenges";
import {fixtureChallenge} from "./fixtures/challengeFixture";
import {buildBigTasks, closingLabel} from "./bigTaskModel";
import {BigTaskList} from "./BigTaskList";

afterEach(cleanup);

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let n = 0;
const question = (exercise: string, over: Partial<OwnChallenge> = {}): OwnChallenge => {
    n += 1;
    const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    return {...fixtureChallenge, ID: id, EventChallengeID: id, EventExerciseID: exercise, SolvedAt: null, Locked: false, Closed: false, Order: n, Snapshot: {...fixtureChallenge.Snapshot, name: `Question ${n}`}, ...over};
};
const info = (over: Record<string, unknown>): BigTaskInfo => bigTaskSchema.parse({ID: A, Name: "Task", Order: 0, State: "open", Reason: "", Solved: 0, Total: null, ...over});
const story = (text: string) => ({root: {type: "root", children: [{type: "paragraph", children: [{type: "text", text}]}]}});
const solved = {SolvedAt: "2026-10-01T10:00:00Z"};

describe("buildBigTasks", () => {
    it("takes the tasks, their order and their counts from the board", () => {
        const tasks = buildBigTasks([question(A, solved), question(A), question(B, solved)], [
            info({ID: B, Name: "Portal", Solved: 1, Total: 1}), info({ID: A, Name: "Night shift", Solved: 1, Total: 2}),
        ]);
        expect(tasks.map(task => [task.title, task.solved, task.total, task.percent, task.finished, task.challenges.length])).toEqual([["Portal", 1, 1, 100, true, 1], ["Night shift", 1, 2, 50, false, 2]]);
    });
    it("counts from the questions while the server sends no total", () => {
        const [task] = buildBigTasks([question(A, solved), question(A)], [info({ID: A, Solved: 1})]);
        expect([task.total, task.percent]).toEqual([2, 50]);
    });
    it("groups a board without big tasks by the module of the questions", () => {
        const tasks = buildBigTasks([question(A, {ModuleName: "Web"}), question(A, {ModuleName: "Web"}), question(B, {ModuleName: "Dump"})]);
        expect(tasks.map(task => [task.title, task.challenges.length]).sort()).toEqual([["Dump", 1], ["Web", 2]]);
    });
    it("names a closed task by what opens it", () => {
        const at = "2026-10-01T14:00:00Z";
        const tasks = buildBigTasks([], [
            info({ID: A, Name: "Timed", State: "closed", Reason: "time", OpensAt: at}),
            info({ID: B, Name: "Second", State: "closed", Reason: "dependency", After: [{ID: A, Name: "First"}]}),
            info({ID: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", Name: "By hand", State: "closed", Reason: "button"}),
        ]);
        expect(tasks.map(task => task.lock)).toEqual([{kind: "time", at}, {kind: "after", names: ["First"]}, {kind: "button"}]);
    });
    it("shows the closing time only when it differs from the event's", () => {
        expect(closingLabel({closesAt: "2026-10-01T17:00:00Z"}, "2026-10-01T17:00:00Z")).toBe("");
        expect(closingLabel({closesAt: null}, null)).toBe("");
        expect(closingLabel({closesAt: "2026-10-01T15:00:00Z"}, "2026-10-01T17:00:00Z")).toMatch(/^до /);
    });
});

describe("BigTaskList", () => {
    it("names the page that has to be confirmed first, as a link", () => {
        const blocking = [blockingSchema.parse({Kind: "page", Slug: "rules", Title: "Правила заходу", Blocks: ["challenge.view"]})];
        render(<BigTaskList blocking={blocking} tasks={buildBigTasks([], [info({ID: A, Name: "Locked", State: "closed", Reason: "confirmation"})])} eventFinish={null} onOpen={vi.fn()} />);
        const link = screen.getByRole("link", {name: "Правила заходу"});
        expect(link.getAttribute("href")).toBe("/rules");
        expect(link.parentElement?.textContent).toBe("Спершу підтвердьте: Правила заходу");
    });
    it("names only a page that holds back the tasks, not one that closes only the machines", () => {
        const blocking = [blockingSchema.parse({Kind: "page", Slug: "labs", Title: "Правила стендів", Blocks: ["lab.access"]}), blockingSchema.parse({Kind: "page", Slug: "rules", Title: "Правила заходу", Blocks: ["challenge.view"]})];
        render(<BigTaskList blocking={blocking} tasks={buildBigTasks([], [info({ID: A, Name: "Locked", State: "closed", Reason: "confirmation"})])} eventFinish={null} onOpen={vi.fn()} />);
        expect(screen.getByRole("link", {name: "Правила заходу"})).toBeTruthy();
        expect(screen.queryByRole("link", {name: "Правила стендів"})).toBeNull();
    });
    it("puts the address of the API in front of the cover path", () => {
        expect(bigTaskSchema.parse({ID: A, Name: "Cover", State: "open", CoverURL: "/api/events/e1/teams/exercises/x/cover"}).CoverURL).toMatch(/^.+\/api\/events\/e1\/teams\/exercises\/x\/cover$/);
        expect(bigTaskSchema.parse({ID: A, Name: "None", State: "open"}).CoverURL).toBeNull();
    });
    it("shows the name, the story, a plain bar with the per cent at its end, and opens the task", () => {
        const onOpen = vi.fn();
        const tasks = buildBigTasks([question(A, solved), question(A)], [info({ID: A, Name: "Night shift", Story: story("The switches opened by themselves."), Solved: 1, Total: 2})]);
        render(<BigTaskList tasks={tasks} eventFinish={null} onOpen={onOpen} />);
        expect(screen.getByRole("heading", {name: "Night shift"})).toBeTruthy();
        expect(screen.getByText("The switches opened by themselves.")).toBeTruthy();
        expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
        expect(screen.getByText("50%").parentElement).toBe(screen.getByRole("progressbar").parentElement);
        fireEvent.click(screen.getByRole("link", {name: /Night shift/}));
        expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({title: "Night shift"}));
    });
    it("says «Finished» for a done task and shows no per cent at 0 or 100", () => {
        render(<BigTaskList tasks={buildBigTasks([question(A, solved), question(B)], [info({ID: A, Name: "Done", Solved: 1, Total: 1}), info({ID: B, Name: "Fresh", Total: 1})])} eventFinish={null} onOpen={vi.fn()} />);
        expect(screen.getByText("Завершено")).toBeTruthy();
        expect(screen.queryByText("0%")).toBeNull();
        expect(screen.queryByText("100%")).toBeNull();
    });
    it("shows only what opens a closed task and does not open it", () => {
        const onOpen = vi.fn();
        render(<BigTaskList tasks={buildBigTasks([question(A)], [info({ID: A, Name: "First", Total: 1}), info({ID: B, Name: "Second", State: "closed", Reason: "dependency", After: [{ID: A, Name: "First"}]})])} eventFinish={null} onOpen={onOpen} />);
        expect(screen.getByText("Відкриється після «First»")).toBeTruthy();
        expect(screen.queryByRole("link", {name: /Second/})).toBeNull();
        expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    });
});

describe("a task whose time is over", () => {
    it("says so instead of the closing time, and still opens to be read", () => {
        const tasks = buildBigTasks([question(A)], [info({ID: A, Name: "Gone", State: "over", Reason: "time", ClosesAt: "2026-10-01T14:00:00Z", Total: 1})]);
        render(<BigTaskList tasks={tasks} eventFinish={null} onOpen={() => undefined} />);
        expect(screen.getByText("Завершено")).toBeTruthy();
        expect(screen.queryByText(/^до /)).toBeNull();
        expect(screen.getByRole("link")).toBeTruthy();
    });
});
