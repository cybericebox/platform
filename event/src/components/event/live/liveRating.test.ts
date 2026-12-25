import {describe, expect, it} from "vitest";
import {liveRatingEvent, liveRatingRows, liveRatingText, liveSampleRating, type LiveRating} from "./liveRating";

const team = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A = team(901), B = team(902);
const rating: LiveRating = {
    Scopes: [{PartID: A, Name: "Перша", Weight: 1}, {PartID: B, Name: "Друга", Weight: 1}],
    Entries: [
        {Place: 1, TeamID: team(1), TeamName: "Alpha", NameHidden: false, Rating: 90, Points: 900, Parts: [{PartID: A, Points: 400, Rating: 80, Place: 2}, {PartID: B, Points: 500, Rating: 100, Place: 1}]},
        {Place: 2, TeamID: team(2), TeamName: "", NameHidden: true, Rating: 50, Points: 500, Parts: [{PartID: A, Points: 500, Rating: 100, Place: 1}]},
        {Place: 3, TeamID: team(3), TeamName: "Gamma", NameHidden: false, Rating: 20, Points: 200, Parts: [{PartID: B, Points: 200, Rating: 40, Place: 2}]},
    ],
};

describe("liveRating", () => {
    it("lists the whole event by its places, a hidden name by its word", () => {
        const rows = liveRatingRows(rating, liveRatingEvent);
        expect(rows.map(row => [row.Rank, row.Points, row.Beside])).toEqual([[1, 90, 900], [2, 50, 500], [3, 20, 200]]);
        expect(rows[1].TeamName).not.toBe("");
    });

    it("lists a part by the places in it, without the teams that are not in it", () => {
        const first = liveRatingRows(rating, A);
        expect(first.map(row => [row.TeamID, row.Rank, row.Points, row.Beside])).toEqual([[team(2), 1, 100, 500], [team(1), 2, 80, 400]]);
        expect(liveRatingRows(rating, B).map(row => row.TeamID)).toEqual([team(1), team(3)]);
    });

    it("takes an unknown part as the whole event", () => {
        expect(liveRatingRows(rating, team(777))).toHaveLength(3);
    });

    it("writes one decimal with the decimal comma", () => {
        expect(liveRatingText(87.25)).toBe("87,3");
        expect(liveRatingText(100)).toBe("100,0");
    });

    it("has a sample for the editor", () => {
        const sample = liveSampleRating([{Rank: 1, TeamID: team(1), TeamName: "A", Points: 500, Solved: 3}, {Rank: 2, TeamID: team(2), TeamName: "B", Points: 300, Solved: 2}]);
        expect(sample.Scopes).toHaveLength(2);
        expect(sample.Entries[0].Rating).toBeGreaterThan(sample.Entries[1].Rating);
    });
});
