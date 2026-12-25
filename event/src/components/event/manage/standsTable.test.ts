import {describe, expect, it} from "vitest";
import type {ManageStand} from "@/api/manageLabs";
import {selectStands} from "./standsTable";
import type {TableFilter} from "./tableFilterModel";

const lab = (ChallengeID: string, Status: string) => ({ChallengeID, ChallengeName: ChallengeID, Status});
const stand = (TeamName: string, Status: string, UpdatedAt: string | null, Labs: unknown[] = []) => ({TeamID: TeamName, TeamName, Moderators: false, Status, Reason: "", UpdatedAt, Labs}) as unknown as ManageStand;
const stands = [
    stand("Team 10", "ready", "2026-09-29T10:00:00Z", [lab("web", "ready")]),
    stand("Team 2", "failed", null, [lab("web", "failed"), lab("pwn", "ready")]),
    stand("Alpha", "creating", "2026-09-29T09:00:00Z"),
];
const names = (search: string, filters: TableFilter[], key = "order", desc = false) => selectStands(stands, search, filters, {key, desc}).map(item => item.TeamName);
const any = (Key: string, ...Values: string[]): TableFilter => ({Key, Op: "any", Values});

describe("stands table", () => {
    it("keeps the server order until a column is chosen", () => {
        expect(names("", [])).toEqual(["Team 10", "Team 2", "Alpha"]);
        expect(names("", [], "team")).toEqual(["Alpha", "Team 2", "Team 10"]);
        expect(names("", [], "status")).toEqual(["Team 2", "Alpha", "Team 10"]);
        expect(names("", [], "updated", true)).toEqual(["Team 10", "Alpha", "Team 2"]);
    });

    it("searches the team and filters by status and task", () => {
        expect(names("team", [])).toEqual(["Team 10", "Team 2"]);
        expect(names("", [any("status", "failed", "creating")])).toEqual(["Team 2", "Alpha"]);
        expect(names("", [any("task", "web")])).toEqual(["Team 10", "Team 2"]);
    });

    it("reads the status of the chosen task's lab", () => {
        expect(names("", [any("task", "pwn"), any("status", "failed")])).toEqual([]);
        expect(names("", [any("task", "web"), any("status", "failed")])).toEqual(["Team 2"]);
    });
});
