import {describe, expect, it} from "vitest";
import {groupTaskDifficulty, groupTaskPoints} from "./groupTaskMeta";

const staticEvent = {Mode: 0 as const, MinPercent: 20, FloorAtPercent: 0, ForceEventScoring: false, PointsByDifficulty: {elementary: 50, trivial: 75, easy: 100, medium: 200, hard: 300, insane: 500}, UpdatedAt: ""};
const dynamicEvent = {...staticEvent, Mode: 1 as const, MinPercent: 20, FloorAtPercent: 50};
const task = (patch: Record<string, unknown> = {}) => ({Points: 150, PointsManual: false, ScoringOverride: null, Snapshot: {name: "Рахунок директора", difficulty: "medium", placeholders: []}, ...patch});

describe("group order: difficulty and points of a task", () => {
    it("names the difficulty like the rest of the panel, nothing for an unknown one", () => {
        expect(groupTaskDifficulty(task())).toBe("Середня");
        expect(groupTaskDifficulty(task({Snapshot: {name: "x", placeholders: []}}))).toBe("");
        expect(groupTaskDifficulty(task({Snapshot: {name: "x", difficulty: "legendary", placeholders: []}}))).toBe("");
    });

    it("shows the points teams score, with the correct Ukrainian plural of the word for ‘point’", () => {
        expect(groupTaskPoints(task(), staticEvent)).toBe("150 балів");
        expect(groupTaskPoints(task({Points: 1}), staticEvent)).toBe("1 бал");
        expect(groupTaskPoints(task({Points: 22}), staticEvent)).toBe("22 бали");
    });

    it("shows the dynamic points of the task's own scoring, or of the event when the task follows it", () => {
        expect(groupTaskPoints(task({ScoringOverride: {Mode: 2, MinPercent: 20, FloorAtPercent: 0}}), staticEvent)).toBe("динамічні 150, мінімум 20%");
        expect(groupTaskPoints(task(), dynamicEvent)).toBe("динамічні 150, мінімум 20%");
        expect(groupTaskPoints(task({ScoringOverride: {Mode: 0, MinPercent: 20, FloorAtPercent: 0}}), dynamicEvent)).toBe("150 балів");
        expect(groupTaskPoints(task({ScoringOverride: {Mode: 0, MinPercent: 20, FloorAtPercent: 0}}), {...dynamicEvent, ForceEventScoring: true})).toBe("динамічні 150, мінімум 20%");
    });

    it("waits for the event scoring before guessing", () => {
        expect(groupTaskPoints(task(), undefined)).toBe("");
    });
});
