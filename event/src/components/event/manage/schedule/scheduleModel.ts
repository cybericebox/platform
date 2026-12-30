import type {ManageLifecycle} from "@/api/manage";
import type {ManageStage, SchedulePartInput} from "@/api/manageStages";
import {t} from "@/i18n/t";
import {getLocale} from "@/utils/language";
import {isoOf, localDateTime} from "../stagesModel";

export const START_BY_SCHEDULE = 0;
export const START_BY_BUTTON = 1;
export const MAX_COUNTDOWN_SECONDS = 120;
const DEFAULT_COUNTDOWN_SECONDS = 10;

export const countdownValid = (seconds: number) => Number.isInteger(seconds) && seconds >= 0 && seconds <= MAX_COUNTDOWN_SECONDS;

// The tab “Time” as it is filled in. `key` stays with a part while it has no ID yet.
export type PartDraft = {key: string; ID: string | null; Name: string; OpensAt: string; ClosesAt: string; StartMode: number; Countdown: number; KeepReadable: boolean};
export type ScheduleDraft = {PublishAt: string; Closes: boolean; WithdrawAt: string; Parts: PartDraft[]};
export type ScheduleErrors = Record<string, string>;

export const newPart = (key: string): PartDraft => ({key, ID: null, Name: "", OpensAt: "", ClosesAt: "", StartMode: START_BY_SCHEDULE, Countdown: DEFAULT_COUNTDOWN_SECONDS, KeepReadable: true});

export const partOfStage = (stage: ManageStage): PartDraft => ({key: stage.ID, ID: stage.ID, Name: stage.Name, OpensAt: localDateTime(stage.OpensAt), ClosesAt: localDateTime(stage.ClosesAt),
    StartMode: stage.StartMode, Countdown: stage.CountdownSeconds, KeepReadable: stage.KeepReadable});

// An event that has no part yet shows one, filled with the dates of the event.
export function toDraft(lifecycle: ManageLifecycle, parts: ManageStage[]): ScheduleDraft {
    return {
        PublishAt: localDateTime(lifecycle.PublishAt),
        Closes: !!lifecycle.WithdrawAt,
        WithdrawAt: localDateTime(lifecycle.WithdrawAt),
        Parts: parts.length ? parts.map(partOfStage) : [{...newPart("first"), OpensAt: localDateTime(lifecycle.StartAt), ClosesAt: localDateTime(lifecycle.FinishAt)}],
    };
}

// The picker edits minutes; an unchanged field keeps the saved seconds.
export function savedInstant(value: string, saved: string | null | undefined): string | null {
    if (!value) return null;
    return saved && value === localDateTime(saved) ? saved : isoOf(value);
}

// A part that runs or has run keeps its start; a closed one keeps its end too.
export function partLocks(stage: ManageStage | undefined) {
    const opened = !!stage && stage.State !== "upcoming";
    return {opens: opened, start: opened || !!stage?.StartedAt, closes: stage?.State === "closed"};
}

export function partsInput(draft: ScheduleDraft, saved: ManageStage[]): SchedulePartInput[] {
    const sent: SchedulePartInput[] = [];
    draft.Parts.forEach((part, index) => {
        const stage = saved.find(item => item.ID === part.ID);
        const locks = partLocks(stage);
        // A part that starts in the minute the one before ends starts at that very instant: saved seconds would overlap.
        const meets = index > 0 && part.OpensAt !== "" && part.OpensAt === draft.Parts[index - 1].ClosesAt;
        sent.push({
            ID: part.ID, Name: part.Name.trim(), StartMode: part.StartMode, KeepReadable: part.KeepReadable,
            OpensAt: (locks.opens ? stage?.OpensAt : meets ? sent[index - 1].ClosesAt : savedInstant(part.OpensAt, stage?.OpensAt)) ?? "",
            ClosesAt: locks.closes ? stage?.ClosesAt || null : savedInstant(part.ClosesAt, stage?.ClosesAt),
            ...(part.StartMode === START_BY_BUTTON && !locks.start ? {CountdownSeconds: part.Countdown} : {}),
        });
    });
    return sent;
}

// What makes two drafts differ for the save: the key and a hidden countdown or closing date do not.
export const draftSignature = (draft: ScheduleDraft) => JSON.stringify({
    ...draft, WithdrawAt: draft.Closes ? draft.WithdrawAt : "",
    Parts: draft.Parts.map(part => ({...part, key: "", Name: part.Name.trim(), Countdown: part.StartMode === START_BY_BUTTON ? part.Countdown : 0})),
});

const time = (value: string) => value ? new Date(value).getTime() : Number.NaN;

const MINUTE = 60_000;
// The first whole minute after a moment: the fields hold minutes.
const after = (moment: number) => Math.floor(moment / MINUTE) * MINUTE + MINUTE;
const highest = (...moments: number[]) => {const known = moments.filter(Number.isFinite); return known.length ? Math.max(...known) : undefined;};
const lowest = (...moments: number[]) => {const known = moments.filter(Number.isFinite); return known.length ? Math.min(...known) : undefined;};

/** What the platform allows the event at all, and the moment «now» is. */
export type ScheduleLimits = {from?: string | null; until?: string | null; now?: number};
export type Bounds = {min?: number; max?: number};

// The window of every date field, by the rules the server checks (ValidateStages, Stage.Apply, the schedule save):
// parts follow one another and may meet, an end comes after its start, all of it between publication and closing and
// inside the time the platform gives, and a moved date of a saved part is not in the past.
export function scheduleBounds(draft: ScheduleDraft, saved: ManageStage[], limits: ScheduleLimits = {}): Record<string, Bounds> {
    const from = time(limits.from ?? ""), until = time(limits.until ?? ""), now = limits.now ?? Number.NaN;
    const publish = time(draft.PublishAt), withdraw = draft.Closes ? time(draft.WithdrawAt) : Number.NaN;
    const bounds: Record<string, Bounds> = {PublishAt: {min: highest(from), max: lowest(time(draft.Parts[0]?.OpensAt ?? ""), until)}};
    draft.Parts.forEach((part, index) => {
        const stage = saved.find(item => item.ID === part.ID);
        const opens = time(part.OpensAt), closes = time(part.ClosesAt);
        const previous = index > 0 ? time(draft.Parts[index - 1].ClosesAt) : Number.NaN;
        const next = index < draft.Parts.length - 1 ? time(draft.Parts[index + 1].OpensAt) : Number.NaN;
        const movedOpens = !!stage && part.OpensAt !== localDateTime(stage.OpensAt);
        const movedCloses = stage?.State === "open" && part.ClosesAt !== localDateTime(stage.ClosesAt);
        bounds[`${part.key}.OpensAt`] = {
            min: highest(publish, previous, movedOpens ? after(now - 1) : Number.NaN),
            max: lowest(closes - MINUTE, withdraw - MINUTE, until - MINUTE),
        };
        bounds[`${part.key}.ClosesAt`] = {
            min: highest(opens + MINUTE, movedCloses ? after(now) : Number.NaN),
            max: lowest(next, withdraw, until),
        };
    });
    const last = draft.Parts[draft.Parts.length - 1];
    bounds.WithdrawAt = {min: highest(time(last?.ClosesAt ?? ""), last?.ClosesAt ? Number.NaN : time(last?.OpensAt ?? "") + MINUTE), max: highest(until)};
    return bounds;
}

const moment = (value: number) => new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"}).format(value);

export function scheduleErrors(draft: ScheduleDraft, saved: ManageStage[], limits: ScheduleLimits = {}): ScheduleErrors {
    const errors: ScheduleErrors = {};
    const bounds = scheduleBounds(draft, saved, limits);
    const until = time(limits.until ?? "");
    // A date before its window is told at its field. Running into the next part is told at that part, so only the
    // platform's end is told from above.
    const check = (field: string, value: number) => {
        const {min} = bounds[field];
        if (min !== undefined && value < min) errors[field] = t("manage.schedule.validation.notBefore", {time: moment(min)});
        else if (value > until) errors[field] = t("manage.schedule.validation.notAfter", {time: moment(until)});
    };
    if (Number.isNaN(time(draft.PublishAt))) errors.PublishAt = t("manage.schedule.validation.publishRequired");
    else check("PublishAt", time(draft.PublishAt));
    draft.Parts.forEach((part, index) => {
        const last = index === draft.Parts.length - 1;
        const locks = partLocks(saved.find(item => item.ID === part.ID));
        if (Number.isNaN(time(part.OpensAt))) errors[`${part.key}.OpensAt`] = t("manage.schedule.validation.startRequired");
        else if (!locks.opens) check(`${part.key}.OpensAt`, time(part.OpensAt));
        if (Number.isNaN(time(part.ClosesAt))) {if (!last) errors[`${part.key}.ClosesAt`] = t("manage.schedule.validation.endRequired");}
        else if (!locks.closes) check(`${part.key}.ClosesAt`, time(part.ClosesAt));
        if (part.StartMode === START_BY_BUTTON && !locks.start && !countdownValid(part.Countdown))
            errors[`${part.key}.Countdown`] = t("manage.stages.countdownInvalid", {max: MAX_COUNTDOWN_SECONDS});
    });
    if (draft.Closes) {
        if (Number.isNaN(time(draft.WithdrawAt))) errors.WithdrawAt = t("manage.schedule.validation.withdrawRequired");
        else check("WithdrawAt", time(draft.WithdrawAt));
    }
    return errors;
}

export function spanParts(milliseconds: number): {days: number; hours: number; minutes: number} {
    const total = Math.round(milliseconds / 60_000);
    return {days: Math.floor(total / 1440), hours: Math.floor(total / 60) % 24, minutes: total % 60};
}

// The place the server names for a refusal: a part by its index or ID and a field, or a field of the schedule.
export function refusedField(draft: ScheduleDraft, context: Record<string, unknown> | undefined): string | null {
    const field = typeof context?.field === "string" ? context.field : null;
    const part = typeof context?.part === "number" ? draft.Parts[context.part] : draft.Parts.find(item => item.ID === context?.partId);
    if (part) return `${part.key}.${field === "CountdownSeconds" ? "Countdown" : field ?? "OpensAt"}`;
    return field;
}
