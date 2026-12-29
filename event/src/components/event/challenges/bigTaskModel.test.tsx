// @vitest-environment jsdom
import {describe, expect, it} from "vitest";
import {bigTaskSchema, type BigTaskInfo, type OwnChallenge} from "@/api/participantChallenges";
import {fixtureChallenge} from "./fixtures/challengeFixture";
import {buildBigTasks, moduleTime, ownEnd} from "./bigTaskModel";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let n = 0;
const question = (exercise: string, over: Partial<OwnChallenge> = {}): OwnChallenge => {
    n += 1;
    const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    return {...fixtureChallenge, ID: id, EventChallengeID: id, EventExerciseID: exercise, SolvedAt: null, Locked: false, Closed: false, Order: n, Snapshot: {...fixtureChallenge.Snapshot, name: `Question ${n}`}, ...over};
};
const info = (over: Record<string, unknown>): BigTaskInfo => bigTaskSchema.parse({ID: A, Name: "Task", Order: 0, State: "open", Reason: "", Solved: 0, Total: null, ...over});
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
    it("takes a module's own end only when it differs from the event's", () => {
        expect(ownEnd({closesAt: "2026-10-01T17:00:00Z"}, "2026-10-01T17:00:00Z")).toBeNull();
        expect(ownEnd({closesAt: null}, null)).toBeNull();
        expect(ownEnd({closesAt: "2026-10-01T15:00:00Z"}, "2026-10-01T17:00:00Z")).toBe(Date.parse("2026-10-01T15:00:00Z"));
    });
    it("counts the time down within a day, names the date further and says nothing without an own end", () => {
        const now = Date.parse("2026-10-01T12:00:00Z");
        const open = {lock: null, over: false, finished: false};
        expect(moduleTime({...open, closesAt: "2026-10-01T15:12:40Z"}, null, now)).toBe("Залишилось 03:12:40");
        expect(moduleTime({...open, closesAt: "2026-10-03T15:00:00Z"}, null, now)).toMatch(/^Закриється 3 жовтня о /);
        expect(moduleTime({...open, closesAt: null}, null, now)).toBe("");
        expect(moduleTime({...open, over: true, closesAt: "2026-10-01T11:00:00Z"}, null, now)).toBe("Закрито");
    });
});

