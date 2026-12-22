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
export const factLabel = (key: string) => known(`manage.eventJournal.fact.${key}`, key.replaceAll("_", " "));
export const objectLabel = (type: string) => known(`manage.eventJournal.object.${type}`, type);

const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const isID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A fact is a short value: a flag, a count, a time, a word, an id of a person or team (shown short), a few words.
export function factValue(value: unknown): string {
    if (value === null || value === undefined || value === "") return t("manage.eventJournal.none");
    if (typeof value === "boolean") return value ? t("manage.eventJournal.yes") : t("manage.eventJournal.no");
    if (Array.isArray(value)) return value.length ? value.map(factValue).join(", ") : t("manage.eventJournal.none");
    if (typeof value === "string" && isoTime.test(value) && !Number.isNaN(Date.parse(value))) {
        return new Date(value).toLocaleString("uk-UA", {day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"});
    }
    if (typeof value === "string" && isID.test(value)) return value.slice(0, 8);
    return String(value);
}

// A value that is a code of a closed list (a decision, a way to open) has its word in the catalog.
export function factValueOf(key: string, value: unknown): string {
    if (typeof value === "string" || typeof value === "number") {
        const word = t(`manage.eventJournal.value.${key}.${value}`);
        if (word !== `manage.eventJournal.value.${key}.${value}`) return word;
    }
    return factValue(value);
}

export type JournalChange = {key: string; name: string; before: unknown; after: unknown; hasBefore: boolean};

// What changed: the facts whose value differs; a fact that only the new state has is shown as set.
export function journalChanges(entry: Pick<JournalEntry, "Before" | "After">): JournalChange[] {
    const keys = [...new Set([...Object.keys(entry.Before), ...Object.keys(entry.After)])];
    return keys
        .filter(key => JSON.stringify(entry.Before[key]) !== JSON.stringify(entry.After[key]))
        .map(key => ({key, name: factLabel(key), before: entry.Before[key], after: entry.After[key], hasBefore: key in entry.Before}));
}

export const changeText = (change: JournalChange) => change.hasBefore
    ? t("manage.eventJournal.changed", {name: change.name, from: factValueOf(change.key, change.before), to: factValueOf(change.key, change.after)})
    : t("manage.eventJournal.set", {name: change.name, value: factValueOf(change.key, change.after)});
