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

const moment = (iso: string) => new Date(iso).toLocaleString("uk-UA", {day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"});
const minutes = (seconds: number) => Math.round(seconds / 60);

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
