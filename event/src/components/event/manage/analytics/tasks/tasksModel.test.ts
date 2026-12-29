import {describe, expect, it} from "vitest";
import {
    difficultyLabel, formatDuration, formatPercent, moduleOptions,
} from "./tasksModel";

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

describe("module options", () => {
    it("offers every module after “all”", () => {
        expect(moduleOptions([{ModuleID: "g1", ModuleName: "Web", Tasks: 1, Attempts: 1, TeamsTried: 1, Solves: 1, SolveRate: 1}]).map(o => o.label)).toEqual(["Усі модулі", "Web"]);
    });
});

describe("difficulty", () => {
    it("labels a missing difficulty", () => expect(difficultyLabel("")).toBe("Не вказана"));
});
