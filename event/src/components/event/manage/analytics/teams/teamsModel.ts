import {getLocale} from "@/utils/language";
import type {AnalyticsInactive, AnalyticsMatrix} from "@/api/manageAnalyticsTasks";
import type {AnalyticsStands, StandTeam} from "@/api/manageAnalyticsStands";
import type {UsageUser} from "@/api/manageAnalyticsUsage";
import {sortRows, type TableFilter, type TableSort} from "../../tableFilterModel";
import {matrixIndex, type MatrixCellKind} from "../progress/progressModel";

// «Команди» / «Учасники»: one row per team (in an individual event, per participant), put together from the reports
// that each know a part: points and solves, the stand, the members and the last activity.

// The shortest threshold the idle report accepts: a team that is not in it was active within these minutes.
export const RECENT_MINUTES = 5;

export type TeamRow = {
    id: string; name: string; points: number | null; solved: number | null;
    task: MatrixCellKind | null;
    lastAt: number | null; recent: boolean; never: boolean;
    stand: StandTeam | null; users: UsageUser[];
};

type Sources = {matrix: AnalyticsMatrix; stands?: AnalyticsStands; users?: UsageUser[]; inactive?: AnalyticsInactive; task: string | null};

const latest = (...times: (string | null)[]) => times.reduce<number | null>((best, time) => time === null ? best : Math.max(best ?? 0, Date.parse(time)), null);

export function teamRows({matrix, stands, users = [], inactive, task}: Sources): TeamRow[] {
    const cell = matrixIndex(matrix);
    const stand = new Map((stands?.Available ? stands.Teams : []).map(team => [team.TeamID, team]));
    const members = new Map<string, UsageUser[]>();
    for (const user of users) members.set(user.TeamID, [...(members.get(user.TeamID) ?? []), user]);
    const idle = new Map((inactive?.Teams ?? []).map(team => [team.TeamID, team]));
    const names = new Map<string, string>(matrix.Teams.map(team => [team.TeamID, team.Name]));
    for (const team of stand.values()) if (!names.has(team.TeamID)) names.set(team.TeamID, team.TeamName);
    const scored = new Map(matrix.Teams.map(team => [team.TeamID, team]));
    return [...names].map(([id, name]) => {
        const own = members.get(id) ?? [];
        // What the members did last; without their rows, the idle report: listed means idle since then, not listed
        // while the event runs means active a moment ago.
        let lastAt = latest(...own.flatMap(user => [user.LastSeenAt, user.LastLabAt]));
        let recent = false, never = false;
        if (own.length === 0 && inactive?.Running) {
            const quiet = idle.get(id);
            if (quiet) {lastAt = latest(quiet.LastActivityAt); never = lastAt === null;}
            else recent = scored.has(id);
        }
        return {
            id, name, points: scored.get(id)?.Points ?? null, solved: scored.get(id)?.Solved ?? null,
            task: task ? cell(id, task).kind : null, lastAt, recent, never, stand: stand.get(id) ?? null, users: own,
        };
    });
}

const taskOrder: MatrixCellKind[] = ["solved", "tried", "untouched"];

// The server order (by rank) until a column is chosen.
export function selectTeams(rows: TeamRow[], team: string | null, search: string, filters: TableFilter[], sort: TableSort): TeamRow[] {
    const needle = search.trim().toLocaleLowerCase(getLocale());
    const statuses = filters.flatMap(filter => filter.Key === "status" && filter.Op === "any" ? filter.Values : []);
    const kept = rows.filter(row => (!team || row.id === team)
        && (!needle || [row.name, ...row.users.map(user => user.UserName)].some(value => value.toLocaleLowerCase(getLocale()).includes(needle)))
        && (!statuses.length || (!!row.stand && statuses.includes(row.stand.Status))));
    return sortRows(kept, sort, (row, key) => {
        switch (key) {
        case "name": return row.name;
        case "points": return row.points;
        case "solved": return row.solved;
        case "task": return row.task ? taskOrder.indexOf(row.task) : null;
        case "activity": return row.recent ? Number.MAX_SAFE_INTEGER : row.lastAt;
        case "stand": return row.stand?.Status ?? null;
        case "failures": return row.stand?.FailureCount ?? null;
        default: return null;
        }
    });
}
