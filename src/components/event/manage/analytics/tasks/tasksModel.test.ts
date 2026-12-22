import {describe, expect, it} from "vitest";
import {noGroupID, TaskRowSchema, type AnalyticsTaskRow} from "@/api/manageAnalyticsTasks";
import {
    difficultyLabel, emptyTaskFilters, filterTasks, formatDuration, formatPercent, groupName, groupOptions, taskFiltersActive, taskTotals,
} from "./tasksModel";

function row(extra: Partial<AnalyticsTaskRow> = {}): AnalyticsTaskRow {
    return TaskRowSchema.parse({
        ChallengeID: "c1", Name: "Web 1", Difficulty: "easy", Points: 100, GroupID: "g1", GroupName: "Web", Attempts: 10, Correct: 4, TeamsTried: 5, TeamsOpened: 6, Solves: 4,
        SolveRate: 0.8, MedianSinceStartSeconds: 600, MedianSinceOpenSeconds: null, FirstBloodTeam: "Blue", FirstBloodAt: null, HintsOpened: 2, HintPoints: 20,
        Calibration: {Verdict: "ok", ExpectedMin: 0.55, ExpectedMax: 0.9}, ...extra,
    });
}

describe("formatDuration", () => {
    it("writes the biggest two units and a dash for nothing", () => {
        expect(formatDuration(null)).toBe("—");
        expect(formatDuration(45)).toBe("45 с");
        expect(formatDuration(600)).toBe("10 хв");
        expect(formatDuration(3900)).toBe("1 год 05 хв");
        expect(formatDuration(90000)).toBe("1 д 1 год");
    });
    it("formats a rate", () => expect(formatPercent(0.256)).toBe("26%"));
});

describe("task filters", () => {
    const rows = [
        row(),
        row({ChallengeID: "c2", Name: "Pwn 1", GroupID: noGroupID, GroupName: "", Calibration: {Verdict: "too_hard", ExpectedMin: 0.55, ExpectedMax: 0.9}}),
        row({ChallengeID: "c3", Name: "Crypto", Calibration: {Verdict: "too_easy", ExpectedMin: 0.1, ExpectedMax: 0.45}}),
    ];
    it("matches the name ignoring case", () => expect(filterTasks(rows, {...emptyTaskFilters, search: "pwn"}).map(r => r.ChallengeID)).toEqual(["c2"]));
    it("filters by group, including the tasks with none", () => {
        expect(filterTasks(rows, {...emptyTaskFilters, group: "g1"}).map(r => r.ChallengeID)).toEqual(["c1", "c3"]);
        expect(filterTasks(rows, {...emptyTaskFilters, group: noGroupID}).map(r => r.ChallengeID)).toEqual(["c2"]);
    });
    it("knows when a filter is on", () => {
        expect(taskFiltersActive(emptyTaskFilters)).toBe(false);
        expect(taskFiltersActive({...emptyTaskFilters, search: " a "})).toBe(true);
    });
    it("names the group option and the empty group", () => {
        expect(groupName({GroupID: noGroupID, GroupName: ""})).toBe("Без групи");
        expect(groupOptions([{GroupID: "g1", GroupName: "Web", Tasks: 1, Attempts: 1, TeamsTried: 1, Solves: 1, SolveRate: 1}]).map(o => o.label)).toEqual(["Усі групи", "Web"]);
    });
});

describe("totals", () => {
    it("counts solved tasks and hints", () => {
        const rows = [row(), row({Solves: 0, HintsOpened: 1, HintPoints: 5})];
        expect(taskTotals(rows)).toEqual({tasks: 2, solved: 1, hints: 3, hintPoints: 25});
    });
    it("labels a missing difficulty", () => expect(difficultyLabel("")).toBe("Не вказана"));
});
