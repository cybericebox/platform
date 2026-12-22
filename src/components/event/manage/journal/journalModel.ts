import type {JournalEntry} from "@/api/manageJournal";
import {t} from "@/i18n/t";

// The groups a filter may name: the part of an action before its dot.
export const JOURNAL_GROUPS = ["lifecycle", "settings", "event", "tasks", "stage", "stands", "pages", "forms", "results", "hints", "participant", "team", "attempts", "staff"] as const;

// A name from the catalog, or the stored word itself when the catalog does not know it yet (the log only grows).
function known(key: string, raw: string): string {
    const text = t(key);
    return text === key ? raw : text;
}
export const actionLabel = (action: string) => known(`manage.eventJournal.action.${action}`, action);
export const groupLabel = (group: string) => known(`manage.eventJournal.group.${group}`, group);
export const objectLabel = (type: string) => known(`manage.eventJournal.object.${type}`, type);
const upperFirst = (text: string) => text.charAt(0).toLocaleUpperCase("uk-UA") + text.slice(1);
export const factLabel = (key: string) => upperFirst(known(`manage.eventJournal.fact.${key}`, key.replaceAll("_", " ")));

// Facts whose value is a code of a closed list: its word is in the catalog, and a code the catalog does not know is
// never shown raw ("changed" says it).
const CODE_KEYS = new Set(["decision", "open_mode", "role", "status", "mode", "participation", "registration", "board_view", "hint_charge_mode", "results_freeze_end_mode", "countdown_finish_mode", "participants_visibility", "scoreboard_visibility", "task_reveal_mode", "join_policy", "trigger", "blocks"]);

const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const isID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// What stands for an id the server gave no name to: the thing was deleted.
export function missingName(key: string): string {
    if (key === "team_id" || key === "to_team" || key === "teams") return t("manage.eventJournal.deleted.team");
    if (key === "captain_id" || key === "captain" || key === "person" || key === "replaced_by" || key === "assigned") return t("manage.eventJournal.deleted.person");
    if (key === "challenge_id") return t("manage.eventJournal.deleted.question");
    return t("manage.eventJournal.deleted.other");
}
export const missingObject = (type: string) => type === "team" ? t("manage.eventJournal.deleted.team") : type === "participant" || type === "staff" ? t("manage.eventJournal.deleted.person") : type === "challenge" ? t("manage.eventJournal.deleted.question") : objectLabel(type);

export type Labels = Record<string, string>;
const UNKNOWN = Symbol("unknown");

// One value in words, or UNKNOWN for a code the catalog has no word for. "" is the catalog's «nothing was set».
function valueWord(key: string, value: unknown, labels: Labels): string | typeof UNKNOWN {
    if (value === null || value === undefined || value === "") return t("manage.eventJournal.none");
    // «Automatic» is the answer before any verdict: nothing was set.
    if (key === "decision" && value === "automatic") return "";
    if (CODE_KEYS.has(key) && (typeof value === "string" || typeof value === "number")) {
        const path = `manage.eventJournal.value.${key}.${value}`;
        const word = t(path);
        return word === path ? UNKNOWN : word;
    }
    if (typeof value === "boolean") return value ? t("manage.eventJournal.yes") : t("manage.eventJournal.no");
    if (Array.isArray(value)) {
        if (!value.length) return t("manage.eventJournal.none");
        const parts = value.map(item => valueWord(key, item, labels));
        return parts.includes(UNKNOWN) ? UNKNOWN : parts.join(", ");
    }
    if (typeof value === "string" && isoTime.test(value) && !Number.isNaN(Date.parse(value))) {
        return new Date(value).toLocaleString("uk-UA", {day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"});
    }
    if (typeof value === "string" && isID.test(value)) return labels[value] ?? missingName(key);
    return String(value);
}

export type JournalChange = {key: string; name: string; before: unknown; after: unknown; hasBefore: boolean};

// What changed: the facts whose value differs; a fact that only the new state has is shown as set.
export function journalChanges(entry: Pick<JournalEntry, "Before" | "After">): JournalChange[] {
    const keys = [...new Set([...Object.keys(entry.Before), ...Object.keys(entry.After)])];
    return keys
        .filter(key => JSON.stringify(entry.Before[key]) !== JSON.stringify(entry.After[key]))
        .map(key => ({key, name: factLabel(key), before: entry.Before[key], after: entry.After[key], hasBefore: key in entry.Before}));
}

export function changeText(change: JournalChange, labels: Labels = {}): string {
    const after = valueWord(change.key, change.after, labels);
    const before = change.hasBefore ? valueWord(change.key, change.before, labels) : null;
    if (after === UNKNOWN || before === UNKNOWN) return t("manage.eventJournal.unknownChanged", {name: change.name});
    // A word of «nothing was set» before (an answer without a verdict) leaves only the new value.
    if (before === null || before === "") return t("manage.eventJournal.set", {name: change.name, value: after});
    return t("manage.eventJournal.changed", {name: change.name, from: before, to: after});
}
