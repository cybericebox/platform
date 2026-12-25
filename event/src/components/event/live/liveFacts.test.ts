import {describe, expect, it} from "vitest";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import type {ManageResultsSnapshot} from "@/api/manageResults";
import {liveFactDefault, liveFacts} from "./liveFacts";

const event = {Participation: 1, StartTime: "2026-09-01T10:00:00Z", FinishTime: "2026-09-01T18:00:00Z"} as unknown as PublicEventInfo;

describe("liveFacts", () => {
    // The server reads a facts block without a list as this set (LiveFactDefault in
    // the backend model eventContent/live_needs.go): change both together.
    it("the default set is the one the server reads", () => {
        expect(liveFactDefault).toEqual(["teams", "tasks", "start"]);
    });

    it("ready numbers of a cut reader replace the solve list", () => {
        const results = {
            Scoreboard: [{TeamID: "t1", TeamName: "Blue"}], Timeline: [], TotalTeams: 4, Tasks: 3,
            Facts: {Solves: 12, SolvedTasks: 5, FirstSolve: {EventTeamID: "t1", EventChallengeID: "c1", ChallengeName: "Warm-up", Points: 10, SolvedAt: "2026-09-01T10:05:00Z"}},
        } as unknown as ManageResultsSnapshot;
        const facts = liveFacts(["solves", "solvedTasks", "firstBlood"], event, results);
        expect(facts.map(fact => fact.value)).toEqual(["12", "5", "Blue"]);
    });
});
