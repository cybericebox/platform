import type {ResultsSettings} from "@/api/manageResults";
import {getLocale} from "@/utils/language";
import {freezeStartAt} from "@/utils/resultsFreeze";

// When the board stops under these settings: the set moment, or so long before the finish.
export function freezeStart(settings: Pick<ResultsSettings, "FreezeStartMode" | "FreezeMinutes" | "FreezeAt">, finishAt: string | null | undefined): Date | null {
    if (settings.FreezeStartMode === "at_time") return settings.FreezeAt ? new Date(settings.FreezeAt) : null;
    return freezeStartAt(finishAt, settings.FreezeMinutes);
}

// «Заморозиться 30.12 о 14:00 (GMT+2), за 24 год до фіналу», in the reader's own time zone.
// Once the moment has passed it says since when the board stands; nothing when the finish has already opened it again.
export function freezeLine(t: (key: string, values?: Record<string, string | number>) => string, start: Date, finishAt: string | null | undefined, opensAtFinish = false, now = Date.now()): string {
    const locale = getLocale();
    const values = {
        date: start.toLocaleDateString(locale, {day: "2-digit", month: "2-digit"}),
        time: start.toLocaleTimeString(locale, {hour: "2-digit", minute: "2-digit", hour12: false}),
        zone: new Intl.DateTimeFormat("en-GB", {timeZoneName: "shortOffset"}).formatToParts(start).find(part => part.type === "timeZoneName")?.value ?? "",
    };
    if (start.getTime() <= now) return opensAtFinish && finishAt && Date.parse(finishAt) <= now ? "" : t("manage.results.settings.lineSince", values);
    const total = finishAt ? Math.round((Date.parse(finishAt) - start.getTime()) / 60000) : 0;
    if (total <= 0) return t("manage.results.settings.line", values);
    const lead = [
        total >= 60 ? t("manage.results.settings.leadHours", {count: Math.floor(total / 60)}) : "",
        total % 60 ? t("manage.results.settings.leadMinutes", {count: total % 60}) : "",
    ].filter(Boolean).join(" ");
    return t("manage.results.settings.lineLead", {...values, lead});
}
