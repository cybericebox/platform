import type {FormDelivery} from "@/api/manageRequirements";
import type {RequirementState} from "@/api/requirements";

export type Tone = "ok" | "warn" | "dim";
export const stateTone: Record<RequirementState, Tone> = {pending: "dim", submitted: "warn", accepted: "ok", returned: "warn", waived: "dim", declined: "dim"};

export type DecisionAction = "accept" | "return" | "waive";

// Which decisions the organiser may take on a delivery of this state (the server refuses the others with 71332).
export function decisionsFor(state: RequirementState): DecisionAction[] {
    if (state === "submitted") return ["accept", "return", "waive"];
    if (state === "pending" || state === "returned") return ["waive"];
    return [];
}

export type StateCounts = Record<RequirementState, number> & {overdue: number};
export function countStates(rows: FormDelivery[]): StateCounts {
    const counts: StateCounts = {pending: 0, submitted: 0, accepted: 0, returned: 0, waived: 0, declined: 0, overdue: 0};
    for (const row of rows) {
        counts[row.State]++;
        if (row.Overdue) counts.overdue++;
    }
    return counts;
}

// The reason an organiser typed: 1..1000 characters after trimming, as the server checks it.
export const MAX_REASON = 1000;
export const reasonValid = (value: string) => value.trim().length > 0 && [...value.trim()].length <= MAX_REASON;

// A new audience is complete when what its kind needs is given.
export function audienceReady(kind: string, belowSize: number, answerKey: string, op: string, value: string, values: string): boolean {
    if (kind === "teams_below_size") return Number.isInteger(belowSize) && belowSize >= 1;
    if (kind !== "by_answer") return true;
    if (!answerKey) return false;
    if (op === "equals" || op === "not_equals") return value.trim() !== "";
    if (op === "any") return values.split(",").some(item => item.trim() !== "");
    return true;
}

// The deadline column is shown only when it says something: a deadline is near (two days) or past, or the rows differ.
export function deadlineMatters(rows: FormDelivery[], now: number): boolean {
    const dates = rows.map(row => row.DeadlineAt).filter((value): value is string => !!value);
    if (dates.length === 0) return false;
    if (rows.some(row => row.Overdue)) return true;
    if (new Set(dates).size > 1 || dates.length !== rows.length) return true;
    return dates.some(value => Date.parse(value) - now < 2 * 24 * 3600_000);
}
