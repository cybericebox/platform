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

// Facts whose value is a code of a closed list, and the codes the backend writes for each: every one has its word in the
// catalog (a test holds it). A code that is not listed is shown as «changed», never raw.
export const CODE_VALUES: Record<string, string[]> = {
    // Not a name of the backend: «mode» of an entry that is about scoring (see journalChanges).
    scoring_mode: ["0", "1", "2", "3"],
    review: ["auto", "organiser"],
    state: ["pending", "submitted", "accepted", "returned", "waived", "declined"],
    participation: [
        "0",
        "1"
    ],
    registration: [
        "0",
        "1",
        "2"
    ],
    scoreboard_visibility: [
        "0",
        "1",
        "2"
    ],
    participants_visibility: [
        "0",
        "1",
        "2"
    ],
    hint_charge_mode: [
        "0",
        "1"
    ],
    board_view: [
        "list",
        "tiles"
    ],
    task_reveal_mode: [
        "all_ready",
        "as_ready"
    ],
    countdown_finish_mode: [
        "before_end",
        "from_start"
    ],
    results_freeze_end_mode: [
        "at_finish",
        "manual"
    ],
    join_policy: [
        "0",
        "1"
    ],
    role: [
        "0",
        "1",
        "2"
    ],
    start_mode: [
        "0",
        "1"
    ],
    kind: [
        "0",
        "1"
    ],
    decision: [
        "accepted",
        "rejected"
    ],
    open_mode: [
        "0",
        "1",
        "2"
    ],
    status: [
        "pending",
        "approved",
        "rejected",
        "none"
    ],
    trigger: [
        "registration_open_completed",
        "registration_approval_submitted",
        "event_finished",
        "at_time",
        "manual"
    ],
    blocks: [
        "challenge.view",
        "challenge.submit",
        "lab.access"
    ]
};
const CODE_KEYS = new Set(Object.keys(CODE_VALUES));
// Facts whose number means different things in different entries (a stage's mode, a scoring mode): said as «changed».
const OPAQUE_KEYS = new Set(["mode", "reason_code"]);

// Every fact name the backend writes into the log, each with its word in the catalog (a test holds it).
export const FACT_KEYS = ["version","enabled","required","team_id","published","hidden","role","captain_id","unmailed","title","status","solved","infrastructure_allowed","hint_costs_set","device","challenge_id","blocks","archive_at","admitted_manually","trigger","to_team","times_restored","times_lost","teams_formed","teams","tasks","sort_order","points","person","open_at","new_account","members","max_flag_attempts","max_choice_attempts","partial_points","points_elementary","points_trivial","points_easy","points_medium","points_hard","points_insane","left_event","invited","include_future","hints_enabled","hints_changed","formed","close_at","batch","assigned","archive_at_restored","attempts_rejected","fields_changed","name_changed","renamed","replaced_by","rows","captain","hints_disabled","after_count","allow_pseudonyms","board_view","countdown_finish_minutes","countdown_finish_mode","countdown_show_finish","countdown_show_start","footer_signature_changed","hint_charge_mode","lab_policy_changed","max_team_size","max_teams","min_team_size","participants_visibility","participation","preview_description_changed","preview_picture_changed","registration","results_banner_changed","results_chart_enabled","results_chart_teams","results_freeze_enabled","results_freeze_end_mode","results_freeze_minutes","results_live_freeze","results_opened","results_rows_limit","scoreboard_visibility","show_difficulty","stand_teardown_minutes","task_reveal_mode","theme_changed","available_from","finish_at","join_policy","manual_finish_at","publish_at","start_at","tag_changed","withdraw_at","floor_percent","forced","min_percent","bonus_first","bonus_second","bonus_third","mode","open_mode","decision","accept_now","added_team_ids","removed_team_ids","closes_at","opens_at","closes_with_event","opens_with_event","keep_readable","kind","returnable","start_mode","reason_code","fields","remind","people","withdrawn","review","state"];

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
    // A task without its own scoring follows the event's.
    if (key === "scoring_mode" && value === null) return t("manage.eventJournal.value.scoring_mode.event");
    if (value === null || value === undefined || value === "") return t("manage.eventJournal.none");
    if (OPAQUE_KEYS.has(key)) return UNKNOWN;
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
    // «mode» is a stage's mode or a scoring mode; only an entry about scoring has the minimum beside it.
    const scoring = keys.includes("min_percent");
    return keys
        .filter(key => JSON.stringify(entry.Before[key]) !== JSON.stringify(entry.After[key]))
        .map(key => {
            const fact = scoring && key === "mode" ? "scoring_mode" : key;
            return {key: fact, name: factLabel(fact), before: entry.Before[key], after: entry.After[key], hasBefore: key in entry.Before};
        });
}

export function changeText(change: JournalChange, labels: Labels = {}): string {
    const after = valueWord(change.key, change.after, labels);
    const before = change.hasBefore ? valueWord(change.key, change.before, labels) : null;
    if (after === UNKNOWN || before === UNKNOWN) return t("manage.eventJournal.unknownChanged", {name: change.name});
    // A word of «nothing was set» before (an answer without a verdict) leaves only the new value.
    if (before === null || before === "") return t("manage.eventJournal.set", {name: change.name, value: after});
    return t("manage.eventJournal.changed", {name: change.name, from: before, to: after});
}
