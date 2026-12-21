// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import type {OwnChallenge} from "@/api/participantChallenges";
import {fixtureChallenge} from "./fixtures/challengeFixture";
import {buildBigTasks, closingLabel} from "./bigTaskModel";
import {BigTaskList} from "./BigTaskList";

afterEach(cleanup);

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let n = 0;
const question = (over: Partial<OwnChallenge>): OwnChallenge => {
    n += 1;
    const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    return {...fixtureChallenge, ID: id, EventChallengeID: id, SolvedAt: null, Practice: false, Locked: false, Closed: false, Order: n, Snapshot: {...fixtureChallenge.Snapshot, name: `Question ${n}`}, ...over};
};
const story = (text: string) => ({root: {type: "root", children: [{type: "paragraph", children: [{type: "text", text}]}]}});

describe("buildBigTasks", () => {
    it("groups the questions by their big task and counts the completion", () => {
        const tasks = buildBigTasks([
            question({EventExerciseID: A, ExerciseName: "Night shift", SortOrder: 2, SolvedAt: "2026-10-01T10:00:00Z"}),
            question({EventExerciseID: A, ExerciseName: "Night shift", SortOrder: 2}),
            question({EventExerciseID: B, ExerciseName: "Portal", SortOrder: 1, SolvedAt: "2026-10-01T10:00:00Z"}),
        ]);
        expect(tasks.map(task => [task.title, task.solved, task.total, task.percent, task.finished])).toEqual([["Portal", 1, 1, 100, true], ["Night shift", 1, 2, 50, false]]);
    });
    it("falls back to the legacy group while the board does not name the big task", () => {
        const tasks = buildBigTasks([question({EventExerciseID: null, GroupID: A, GroupName: "Web", GroupOrder: 1}), question({EventExerciseID: null, GroupID: A, GroupName: "Web", GroupOrder: 1})]);
        expect(tasks).toHaveLength(1);
        expect(tasks[0].title).toBe("Web");
    });
    it("names a closed task by what opens it: the time, or the tasks it comes after", () => {
        const future = new Date(Date.now() + 3_600_000).toISOString();
        const tasks = buildBigTasks([
            question({EventExerciseID: A, ExerciseName: "First"}),
            question({EventExerciseID: B, ExerciseName: "Second", Locked: true, After: [A]}),
        ]);
        expect(tasks[1].lock).toEqual({kind: "after", names: ["First"]});
        expect(buildBigTasks([question({EventExerciseID: A, ExerciseName: "Timed", Locked: true, OpenAt: future})])[0].lock).toEqual({kind: "time", at: future});
    });
    it("shows the closing time only when it differs from the event's", () => {
        expect(closingLabel({closesAt: "2026-10-01T17:00:00Z"}, "2026-10-01T17:00:00Z")).toBe("");
        expect(closingLabel({closesAt: null}, null)).toBe("");
        expect(closingLabel({closesAt: "2026-10-01T15:00:00Z"}, "2026-10-01T17:00:00Z")).toMatch(/^до /);
    });
});

describe("BigTaskList", () => {
    it("shows the name, the story, the per cent and a plain bar, and opens the task", () => {
        const onOpen = vi.fn();
        const tasks = buildBigTasks([
            question({EventExerciseID: A, ExerciseName: "Night shift", Narrative: {Story: story("The switches opened by themselves."), CoverFileID: null, CoverURL: null}, SolvedAt: "2026-10-01T10:00:00Z"}),
            question({EventExerciseID: A, ExerciseName: "Night shift"}),
        ]);
        render(<BigTaskList tasks={tasks} eventFinish={null} onOpen={onOpen} />);
        expect(screen.getByRole("heading", {name: "Night shift"})).toBeTruthy();
        expect(screen.getByText("50%")).toBeTruthy();
        expect(screen.getByText("The switches opened by themselves.")).toBeTruthy();
        expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
        fireEvent.click(screen.getByRole("link", {name: /Night shift/}));
        expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({title: "Night shift"}));
    });
    it("says «Finished» for a done task and shows no per cent at 0 or 100", () => {
        render(<BigTaskList tasks={buildBigTasks([question({EventExerciseID: A, ExerciseName: "Done", SolvedAt: "2026-10-01T10:00:00Z"}), question({EventExerciseID: B, ExerciseName: "Fresh"})])} eventFinish={null} onOpen={vi.fn()} />);
        expect(screen.getByText("Завершено")).toBeTruthy();
        expect(screen.queryByText("0%")).toBeNull();
        expect(screen.queryByText("100%")).toBeNull();
    });
    it("shows only what opens a closed task and does not open it", () => {
        const onOpen = vi.fn();
        render(<BigTaskList tasks={buildBigTasks([question({EventExerciseID: A, ExerciseName: "First"}), question({EventExerciseID: B, ExerciseName: "Second", Locked: true, After: [A]})])} eventFinish={null} onOpen={onOpen} />);
        expect(screen.getByText("Відкриється після «First»")).toBeTruthy();
        expect(screen.queryByRole("link", {name: /Second/})).toBeNull();
        expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    });
});
