import {getLocale} from "@/utils/language";
import type {RunPart, RunState} from "@/api/manageRun";

export type NowParts = {current: RunPart; next: RunPart | null};

// The page shows one part large: the first that is not closed (the last one when all are closed); the next is one line.
export function nowParts(state: RunState): NowParts {
    const parts = state.Parts.length ? state.Parts : [state.Event];
    const index = parts.findIndex(part => part.Phase !== "closed");
    const current = index >= 0 ? parts[index] : parts[parts.length - 1];
    const next = index >= 0 ? parts.slice(index + 1).find(part => part.Phase !== "closed") ?? null : null;
    return {current, next};
}

// A countdown whose T0 has passed on the database clock is already open (the refetch confirms it).
export function effectivePhase(part: RunPart, serverNow: number): RunPart["Phase"] {
    if (part.Phase === "countdown" && Date.parse(part.StartAt) <= serverNow) return "open";
    if (part.Phase === "open" && part.EndAt && Date.parse(part.EndAt) <= serverNow) return "closed";
    return part.Phase;
}

export function secondsUntil(iso: string | null, serverNow: number): number {
    if (!iso) return 0;
    return Math.max(0, Math.ceil((Date.parse(iso) - serverNow) / 1000));
}

const pad = (value: number) => String(value).padStart(2, "0");
export function clockText(totalSeconds: number): string {
    return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor(totalSeconds / 60) % 60)}:${pad(totalSeconds % 60)}`;
}

// «11:00», and «3 жовтня 11:00» when the day is not today.
export function timeLabel(iso: string | null, now: number): string {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const time = date.toLocaleTimeString(getLocale(), {hour: "2-digit", minute: "2-digit", hour12: false});
    return date.toDateString() === new Date(now).toDateString() ? time : `${date.toLocaleDateString(getLocale(), {day: "numeric", month: "long"})} ${time}`;
}

export const addMinutes = (iso: string, minutes: number) => new Date(Date.parse(iso) + minutes * 60_000).toISOString();
