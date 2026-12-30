import {describe, expect, it} from "vitest";
import type {ManageStage} from "@/api/manageStages";
import {isoOf, shortBreaks} from "./stagesModel";

const stage = (extra: Partial<ManageStage> = {}): ManageStage => ({
    ID: "11111111-1111-4111-8111-111111111111", Name: "Частина", RatingWeight: 1, KeepReadable: true, StartMode: 0, StartedAt: null, CountdownSeconds: 10, OpensAt: "2026-10-01T10:00:00Z", ClosesAt: "2026-10-01T12:00:00Z",
    LabRetentionMinutes: null, State: "upcoming", First: false, Last: false, DeployLeadMinutes: 0, ...extra,
});

describe("instants of the date fields", () => {
    it("reads an empty field as no instant", () => {
        expect(isoOf("2026-10-01T10:00")).toBe(new Date("2026-10-01T10:00").toISOString());
        expect(isoOf("")).toBeNull();
    });
});

describe("short breaks", () => {
    it("flags a break shorter than the lead of the stage after it", () => {
        const first = stage({ClosesAt: "2026-10-01T12:00:00Z"});
        const next = stage({ID: "22222222-2222-4222-8222-222222222222", Name: "Другий", OpensAt: "2026-10-01T12:05:00Z", DeployLeadMinutes: 15});
        expect(shortBreaks([first, next])).toEqual([{id: next.ID, name: "Другий", minutes: 15}]);
        expect(shortBreaks([first, {...next, OpensAt: "2026-10-01T12:30:00Z"}])).toEqual([]);
        expect(shortBreaks([first, {...next, DeployLeadMinutes: 0}])).toEqual([]);
        expect(shortBreaks([first])).toEqual([]);
    });
});