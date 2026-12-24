import {getLocale} from "@/utils/language";
import type {ManageResultsSnapshot} from "@/api/manageResults";
import {t} from "@/i18n/t";

// The overall rating of the event as the rows of a table: the whole event, or one part of it. The server decides who
// and what may be named (a part that has not begun, a name withheld); the client only orders what it got.
export type LiveRating = NonNullable<ManageResultsSnapshot["Rating"]>;
export type LiveRatingEntry = LiveRating["Entries"][number];

export const liveRatingEvent = "event";

export type LiveRatingRow = {
    Rank: number; TeamID: string; TeamName: string; NameHidden?: boolean;
    // The main number: the rating 0..100 of the whole event or of the chosen part.
    Points: number; Solved: number;
    // The points beside it.
    Beside: number;
    Parts: LiveRating["Entries"][number]["Parts"];
};

function name(entry: LiveRatingEntry): string {
    return entry.NameHidden ? t("scoreboard.nameHidden") : entry.TeamName;
}

// The rows for a scope: "event" keeps the places of the whole event; a part is the same teams in the order of their place
// in that part (a team that is not in the part is not listed).
export function liveRatingRows(rating: LiveRating, scope: string): LiveRatingRow[] {
    if (scope === liveRatingEvent || !rating.Scopes.some(item => item.PartID === scope)) {
        return rating.Entries.map(entry => ({Rank: entry.Place, TeamID: entry.TeamID, TeamName: name(entry), Points: entry.Rating, Solved: 0, Beside: entry.Points, Parts: entry.Parts}));
    }
    const rows: LiveRatingRow[] = [];
    for (const entry of rating.Entries) {
        const part = entry.Parts.find(item => item.PartID === scope);
        if (part) rows.push({Rank: part.Place, TeamID: entry.TeamID, TeamName: name(entry), Points: part.Rating, Solved: 0, Beside: part.Points, Parts: entry.Parts});
    }
    return rows.sort((a, b) => a.Rank - b.Rank);
}

// One decimal, the decimal comma of the screen language.
export function liveRatingText(value: number): string {
    return value.toLocaleString(getLocale(), {minimumFractionDigits: 1, maximumFractionDigits: 1});
}

// A rating for the editor, built from the sample board: two parts, the leader first in both.
export function liveSampleRating(board: ManageResultsSnapshot["Scoreboard"]): LiveRating {
    const scopes = [{PartID: "00000000-0000-4000-8000-000000000801", Name: t("live.sample.part.1"), Weight: 1}, {PartID: "00000000-0000-4000-8000-000000000802", Name: t("live.sample.part.2"), Weight: 1}];
    return {
        Scopes: scopes,
        Entries: board.map((team, index) => {
            const first = Math.max(0, 100 - index * 2.4), second = Math.max(0, 100 - index * 1.9);
            return {Place: team.Rank, TeamID: team.TeamID, TeamName: team.TeamName, NameHidden: false, Rating: Math.round((first + second)) / 2, Points: team.Points,
                Parts: [{PartID: scopes[0].PartID, Points: Math.round(team.Points * 0.6), Rating: first, Place: index + 1}, {PartID: scopes[1].PartID, Points: Math.round(team.Points * 0.4), Rating: second, Place: index + 1}]};
        }),
    };
}
