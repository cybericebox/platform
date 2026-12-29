import {getLocale} from "@/utils/language";
import {t} from "@/i18n/t";

/** When a module shows: 0 at the start (of its part or the event), 1 at a date, 2 by the button, 3 after the start, 4 not chosen. */
export const SHOWING = {atStart: 0, atTime: 1, byButton: 2, afterStart: 3, notChosen: 4} as const;
export type Until = "end" | "after" | "at";

export type Showing = {OpenMode: number; OpenAt: string | null; OpenAfterSeconds: number | null; CloseAt: string | null; CloseAfterSeconds: number | null};

type Source = {OpenMode: number; OpenAt?: string | null; OpenAfterSeconds?: number | null; CloseAt?: string | null; CloseAfterSeconds?: number | null};

export const showingOf = (source: Source): Showing => ({
    OpenMode: source.OpenMode, OpenAt: source.OpenAt ?? null, OpenAfterSeconds: source.OpenAfterSeconds ?? null,
    CloseAt: source.CloseAt ?? null, CloseAfterSeconds: source.CloseAfterSeconds ?? null,
});

export const untilOf = (showing: Showing): Until => showing.CloseAt ? "at" : showing.CloseAfterSeconds ? "after" : "end";

const shortMoment = (iso: string) => new Date(iso).toLocaleString(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});
const moment = (iso: string) => new Date(iso).toLocaleString(getLocale(), {day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"});
const minutes = (seconds: number) => Math.round(seconds / 60);

/** The column of the list: when it shows and, when not to the end, until when, in a few words. */
export function showingShort(showing: Showing): string {
    const from = showing.OpenMode === SHOWING.atStart ? t("manage.showing.short.atStart")
        : showing.OpenMode === SHOWING.byButton ? t("manage.showing.short.byButton")
        : showing.OpenMode === SHOWING.atTime && showing.OpenAt ? shortMoment(showing.OpenAt)
        : showing.OpenMode === SHOWING.afterStart && showing.OpenAfterSeconds ? t("manage.showing.short.after", {minutes: minutes(showing.OpenAfterSeconds)})
        : null;
    if (from === null) return t("manage.showing.short.notChosen");
    const until = showing.CloseAt ? shortMoment(showing.CloseAt)
        : showing.CloseAfterSeconds ? t("manage.showing.short.untilAfter", {minutes: minutes(showing.CloseAfterSeconds)}) : "";
    return until ? t("manage.showing.short.until", {from, until}) : from;
}

/** The setting in one line: when it shows and, when not to the end, until when. */
export function showingText(showing: Showing, inPart: boolean): string {
    const from = showing.OpenMode === SHOWING.atStart ? t(inPart ? "manage.showing.atPartStart" : "manage.showing.atStart")
        : showing.OpenMode === SHOWING.atTime && showing.OpenAt ? moment(showing.OpenAt)
        : showing.OpenMode === SHOWING.byButton ? t("manage.showing.byButton")
        : showing.OpenMode === SHOWING.afterStart && showing.OpenAfterSeconds ? t("manage.showing.afterStart", {minutes: minutes(showing.OpenAfterSeconds)})
        : t("manage.showing.notChosen");
    if (showing.OpenMode === SHOWING.notChosen) return from;
    const until = showing.CloseAt ? t("manage.showing.untilAt", {date: moment(showing.CloseAt)})
        : showing.CloseAfterSeconds ? t("manage.showing.untilAfter", {minutes: minutes(showing.CloseAfterSeconds)}) : "";
    return until ? `${from} · ${until}` : from;
}

type Ordered = {ID: string; ExerciseName: string; OpenMode: number; After?: string[] | null};

/**
 * The name of the module that keeps this one shut for good: it comes after a module that never shows (not chosen, or
 * itself behind such a one). "" when nothing does, or when the module is not chosen itself (that warning says enough).
 */
export function blockerOf(module: Ordered, all: Ordered[]): string {
    if (module.OpenMode === SHOWING.notChosen) return "";
    const byID = new Map(all.map(item => [item.ID, item]));
    const never = (item: Ordered, seen: Set<string>): boolean => item.OpenMode === SHOWING.notChosen
        || (item.After ?? []).some(id => {
            const next = byID.get(id);
            if (!next || seen.has(id)) return false;
            seen.add(id);
            return never(next, seen);
        });
    const found = (module.After ?? []).map(id => byID.get(id)).find(item => !!item && never(item, new Set([item.ID])));
    return found ? found.ExerciseName : "";
}
