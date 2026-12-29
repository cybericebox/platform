import {expect, it} from "vitest";
import {withDone} from "./useOwnProgress";

const solve = {EventChallengeID: "a", ChallengeName: "Flag", Category: "m", Points: 100, SolvedAt: "2026-10-01T00:00:00Z", SolvedByUserID: "u", SolvedByName: "Олена", FirstBlood: true};

it("adds the done tasks the results do not list, and none twice", () => {
    const rows = withDone([solve], [{id: "a", name: "Flag", module: "m", at: solve.SolvedAt, by: "Олена"}, {id: "b", name: "Choice", module: "m", at: solve.SolvedAt, by: "Іван"}]);
    expect(rows.map(row => [row.EventChallengeID, row.Points, row.SolvedByName])).toEqual([["a", 100, "Олена"], ["b", 0, "Іван"]]);
});
