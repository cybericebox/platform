import {type AnalyticsModuleRow, type AnalyticsTaskRow} from "@/api/manageAnalyticsTasks";
import {t} from "@/i18n/t";
import {taskDifficultyKey} from "@ui/difficulty/difficulty";

// Pure helpers of “Task” (§6.3): formatting, filters, totals and the sort values.

export const difficultyOrder = ["elementary", "easy", "medium", "hard", "expert"] as const;

export const difficultyLabel = (difficulty: string) =>
    (difficultyOrder as readonly string[]).includes(difficulty) ? t(taskDifficultyKey(difficulty)) : t("manage.analytics.tasks.difficultyUnknown");

export const formatPercent = (rate: number) => `${Math.round(rate * 100)}%`;

// 45 s, 12 min, 2 h 05 min, 1 d 3 h; "—" when there is nothing to measure.
export function formatDuration(seconds: number | null): string {
    if (seconds === null) return "—";
    const total = Math.max(0, Math.round(seconds));
    if (total < 60) return t("manage.analytics.duration.seconds", {seconds: total});
    const minutes = Math.floor(total / 60);
    if (minutes < 60) return t("manage.analytics.duration.minutes", {minutes});
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return t("manage.analytics.duration.hours", {hours, minutes: String(minutes % 60).padStart(2, "0")});
    return t("manage.analytics.duration.days", {days: Math.floor(hours / 24), hours: hours % 24});
}

// What a column of the task table sorts by; nothing to measure sorts last.
export function taskSortValue(row: AnalyticsTaskRow, key: string): string | number | null {
    switch (key) {
        case "task": return row.Name;
        case "difficulty": return (difficultyOrder as readonly string[]).includes(row.Difficulty) ? (difficultyOrder as readonly string[]).indexOf(row.Difficulty) : null;
        case "attempts": return row.Attempts;
        case "tried": return row.TeamsTried;
        case "solves": return row.Solves;
        case "rate": return row.TeamsTried > 0 ? row.SolveRate : null;
        case "sinceStart": return row.MedianSinceStartSeconds;
        case "sinceOpen": return row.MedianSinceOpenSeconds;
        case "firstBlood": return row.FirstBloodAt ? Date.parse(row.FirstBloodAt) : null;
        case "hints": return row.HintsOpened;
        default: return null;
    }
}

export const allModules = "all";

export function moduleOptions(modules: AnalyticsModuleRow[]): {value: string; label: string}[] {
    return [{value: allModules, label: t("manage.analytics.tasks.filter.allModules")}, ...modules.map(row => ({value: row.ModuleID, label: row.ModuleName}))];
}

