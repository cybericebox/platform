import type {RunState} from "@/api/manageRun";

// The state as the page shows it: a countdown whose T0 has passed is already running (the refetch confirms it).
export function effectivePhase(state: RunState, serverNow: number): RunState["Phase"] {
    if (state.Phase === "countdown" && state.StartsAt && Date.parse(state.StartsAt) <= serverNow) return "running";
    if (state.Phase === "running" && state.EndsAt && Date.parse(state.EndsAt) <= serverNow) return "over";
    return state.Phase;
}

export function secondsUntil(iso: string | null, serverNow: number): number {
    if (!iso) return 0;
    return Math.max(0, Math.ceil((Date.parse(iso) - serverNow) / 1000));
}

const pad = (value: number) => String(value).padStart(2, "0");
export function clockText(totalSeconds: number): string {
    return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor(totalSeconds / 60) % 60)}:${pad(totalSeconds % 60)}`;
}

export function hhmm(iso: string | null): string {
    if (!iso) return "";
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("uk-UA", {hour: "2-digit", minute: "2-digit", hour12: false});
}

export const addMinutes = (iso: string, minutes: number) => new Date(Date.parse(iso) + minutes * 60_000).toISOString();
