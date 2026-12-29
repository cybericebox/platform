import {t} from "@/i18n/t";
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
    const {date, time} = dayAndTime(iso, now);
    return date ? `${date} ${time}` : time;
}

/** Date and clock, today too: for a span longer than a day. */
export const dateTimeLabel = (iso: string) => new Date(iso).toLocaleString(getLocale(), {day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false});

/** The same moment inside a sentence: the preposition stands before the clock, never before the date. */
export function atLabel(iso: string | null, now: number): string {
    const {date, time} = dayAndTime(iso, now);
    if (!time) return "";
    return date ? t("manage.now.dateAtTime", {date, time}) : t("manage.now.atTime", {time});
}

/** The clock of a moment and, when it is not today, its date. */
function dayAndTime(iso: string | null, now: number): {date: string; time: string} {
    const moment = iso ? new Date(iso) : null;
    if (!moment || Number.isNaN(moment.getTime())) return {date: "", time: ""};
    const time = moment.toLocaleTimeString(getLocale(), {hour: "2-digit", minute: "2-digit", hour12: false});
    const today = moment.toDateString() === new Date(now).toDateString();
    return {date: today ? "" : moment.toLocaleDateString(getLocale(), {day: "numeric", month: "long"}), time};
}

/** A moment on the line of the event: day, month and clock. */
export const shortMoment = (iso: string) => new Date(iso).toLocaleString(getLocale(), {day: "numeric", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false});

/** A number with its thousands apart: «1 200». */
export const figure = (value: number) => new Intl.NumberFormat(getLocale(), {useGrouping: "always"} as Intl.NumberFormatOptions).format(value);

export const addMinutes = (iso: string, minutes: number) => new Date(Date.parse(iso) + minutes * 60_000).toISOString();
