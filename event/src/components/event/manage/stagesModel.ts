import type {ManageStage} from "@/api/manageStages";
import {partLabel} from "@/utils/partLabel";

// «2026-10-01T10:00» for a datetime input from an ISO instant, in the browser's zone.
export function localDateTime(iso: string | null): string {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

// The breaks shorter than the lead the platform computes for the stage after them: that stage's labs then deploy while
// the previous one is still running.
export function shortBreaks(stages: ManageStage[]): {id: string; name: string; minutes: number}[] {
    const out: {id: string; name: string; minutes: number}[] = [];
    for (let index = 1; index < stages.length; index++) {
        const lead = stages[index].DeployLeadMinutes;
        const gap = Date.parse(stages[index].OpensAt) - Date.parse(stages[index - 1].ClosesAt);
        if (lead > 0 && Number.isFinite(gap) && gap < lead * 60_000) out.push({id: stages[index].ID, name: partLabel(stages[index], stages), minutes: lead});
    }
    return out;
}

// An instant in the future from a datetime input value, or null when it is empty or not a date.
export function isoOf(local: string): string | null {
    if (!local) return null;
    const time = new Date(local).getTime();
    return Number.isNaN(time) ? null : new Date(time).toISOString();
}
