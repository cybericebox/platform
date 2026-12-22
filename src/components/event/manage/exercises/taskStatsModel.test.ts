import {describe, expect, it} from "vitest";
import type {EventBoardChallenge, EventExerciseAttachment} from "@/api/manageChallenges";
import type {BoardSet} from "./challengeOrder";
import {taskStats, taskTopPoints} from "./taskStatsModel";

const hint = {ID: "h", Text: "", Level: "nudge", Cost: 0, Overridden: false} as EventBoardChallenge["Hints"][number];
const dynamic = {Mode: 1 as const, MinPercent: 20, FloorAtPercent: 50};

const challenge = (id: string, patch: Partial<EventBoardChallenge> = {}): EventBoardChallenge => ({
    ID: id, TaskID: id, GroupID: null, PrerequisiteIDs: [], Order: 0, Points: 100, PointsManual: false, ScoringOverride: null,
    HintsEnabled: true, Published: true, MaxFlagAttempts: null, BoardOrder: null, Snapshot: {name: id, difficulty: "easy", placeholders: []}, Hints: [],
    ...patch,
});
const set = (id: string, challenges: EventBoardChallenge[], patch: Partial<EventExerciseAttachment> = {}): BoardSet => ({
    attachment: {ID: id, Infrastructure: false, StageID: null, Tags: [], ...patch} as EventExerciseAttachment, challenges,
});

describe("task top points", () => {
    it("is what the task is worth: dynamic scoring goes down from it; theory awards nothing", () => {
        expect(taskTopPoints(challenge("a", {Points: 250}))).toBe(250);
        expect(taskTopPoints(challenge("b", {Points: 40, ScoringOverride: dynamic}))).toBe(40);
        expect(taskTopPoints(challenge("c", {Points: 70, Snapshot: {name: "c", placeholders: [], kind: "theory"}}))).toBe(0);
    });
});

describe("task stats", () => {
    const sets = [
        set("web", [
            challenge("w1", {Snapshot: {name: "w1", difficulty: "hard", placeholders: []}, Hints: [hint, hint], GroupID: "g2"}),
            challenge("w2", {Published: false, Snapshot: {name: "w2", placeholders: []}}),
        ], {Tags: ["web", "auth", "web "], StageID: "s1"}),
        set("net", [
            challenge("n1", {ScoringOverride: dynamic, Snapshot: {name: "n1", difficulty: "elementary", placeholders: []}, GroupID: "g1"}),
            challenge("n2", {Hints: [hint], Snapshot: {name: "n2", difficulty: "hard", placeholders: []}, GroupID: "gone"}),
        ], {Infrastructure: true, Tags: ["web"], StageID: "unknown-stage"}),
        set("bare", [challenge("b1", {Snapshot: {name: "b1", difficulty: "legendary", placeholders: []}})]),
    ];

    it("counts tasks, shown and hidden, points, infrastructure and hints", () => {
        const stats = taskStats(sets);
        expect(stats).toMatchObject({sets: 3, tasks: 5, published: 4, hidden: 1, withInfrastructure: 2, withHints: 2, hints: 3});
        // five tasks of 100; the hidden one is not on the board.
        expect(stats.maxPoints).toBe(500);
        expect(stats.publishedMaxPoints).toBe(400);
    });

    it("lists difficulties in the catalog order with the unknown ones last", () => {
        expect(taskStats(sets).byDifficulty).toEqual([
            {key: "elementary", count: 1}, {key: "hard", count: 2}, {key: null, count: 2},
        ]);
    });

    it("counts a task under every category of its set, most used first, uncategorised last", () => {
        expect(taskStats(sets).byCategory).toEqual([
            {key: "web", count: 4}, {key: "auth", count: 2}, {key: null, count: 1},
        ]);
    });

    it("follows the stage and group order; unknown and missing ids go to the «none» bucket", () => {
        const stats = taskStats(sets, {stageOrder: ["s0", "s1"], groupOrder: ["g1", "g2"]});
        expect(stats.byStage).toEqual([{key: "s1", count: 2}, {key: null, count: 3}]);
        expect(stats.byGroup).toEqual([{key: "g1", count: 1}, {key: "g2", count: 1}, {key: null, count: 3}]);
    });

    it("leaves theory out of the difficulties: it has none, which is not «not set»", () => {
        const stats = taskStats([set("intro", [
            challenge("t1", {Snapshot: {name: "t1", placeholders: [], kind: "theory"}}),
            challenge("p1"),
        ])]);
        expect(stats.tasks).toBe(2);
        expect(stats.byDifficulty).toEqual([{key: "easy", count: 1}]);
    });

    it("is empty without sets", () => {
        expect(taskStats([])).toMatchObject({sets: 0, tasks: 0, maxPoints: 0, byDifficulty: [], byCategory: []});
    });
});
