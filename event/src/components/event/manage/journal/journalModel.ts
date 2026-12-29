import {getLocale} from "@/utils/language";
import {shortDateTime} from "@ui/table/shortDate";
import type {JournalEntry} from "@/api/manageJournal";
import {t} from "@/i18n/t";

// The groups a filter may name: the part of an action before its dot.
export const JOURNAL_GROUPS = ["lifecycle", "settings", "event", "tasks", "stage", "stands", "pages", "forms", "results", "hints", "participant", "team", "attempts", "staff", "requirements", "question", "run", "cases", "reports", "mail", "broadcast"] as const;

// Every action and object type the backend writes (model/eventJournal): a test holds a word for each.
export const BACKEND_ACTIONS = ["lifecycle.updated","settings.updated","settings.theme_updated","settings.appearance_updated","settings.branding_updated","event.updated","event.renamed","event.archived","event.restored","tasks.placement_updated","tasks.showing_updated","tasks.opened","tasks.detached","tasks.order_updated","event.infrastructure_updated","event.scoring_updated","stage.created","stage.updated","stage.deleted","stands.timing_updated","stands.team_recreated","stands.device_reset","stands.device_rescue","pages.landing_published","pages.landing_unpublished","pages.page_published","pages.gate_updated","pages.confirmation_waived","pages.live_published","forms.assigned","forms.created","forms.updated","forms.deleted","requirements.blocks_updated","requirements.rule_deleted","requirements.remind_switched","requirements.reminded","requirements.accepted","requirements.returned","requirements.waived","results.settings_updated","results.opened","results.screen_shown","results.notice_sent","tasks.visibility_updated","hints.costs_updated","tasks.challenge_updated","tasks.marked_wrong","tasks.unmarked_wrong","participant.approved","participant.rejected","participant.visibility_updated","participant.answers_updated","participant.code_issued","settings.sign_in_code_updated","participant.moved","participant.assigned","participant.replaced","participant.removed_from_team","participant.invited","participant.invitation_revoked","participant.invitation_accepted_for","participant.invitation_email_changed","team.created","team.updated","team.deleted","team.captain_changed","team.formed","team.admission_changed","team.hidden_changed","attempts.decided","question.answer_added","question.withdrawn","question.correction_undone","attempts.solve_annulled","run.started","run.cancelled","run.extended","run.finished","stage.teams_changed","staff.set","staff.removed","staff.until_changed","staff.invited","staff.invitation_withdrawn","staff.invitation_refused","staff.head_changed","staff.head_invited","cases.decided","cases.revised","team.suspended","team.excluded","team.restored","participant.excluded","participant.restored","reports.answered","cases.opened","mail.resent","broadcast.sent","results.file_downloaded"];
export const BACKEND_OBJECTS = ["event","stage","team","participant","task","challenge","attempt","page","form","stand","staff","case","report","mail","broadcast"];
// Ids of rows of the log itself: the server has no name for them, so they are not shown.
const HIDDEN_KEYS = new Set(["correction_id","undoes_id","report_id","head"]);

// A name from the catalog, or the stored word itself when the catalog does not know it yet (the log only grows).
function known(key: string, raw: string): string {
    const text = t(key);
    return text === key ? raw : text;
}
export const actionLabel = (action: string) => known(`manage.eventJournal.action.${action}`, action);
export const groupLabel = (group: string) => known(`manage.eventJournal.group.${group}`, group);
export const objectLabel = (type: string) => known(`manage.eventJournal.object.${type}`, type);
const upperFirst = (text: string) => text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1);
export const factLabel = (key: string) => upperFirst(known(`manage.eventJournal.fact.${key}`, key.replaceAll("_", " ")));

// Facts whose value is a code of a closed list, and the codes the backend writes for each: every one has its word in the
// catalog (a test holds it). A code that is not listed is shown as «changed», never raw.
export const CODE_VALUES: Record<string, string[]> = {
    file: ["report", "results", "archive"],
    channels: ["in_app", "email"],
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
    results_freeze_start_mode: [
        "before_finish",
        "at_time"
    ],
    join_policy: [
        "0",
        "1"
    ],
    // Not a name of the backend: «role» said by a word is a staff role, a number is a team role (see journalChanges).
    staff_role: ["none", "owner", "moderator", "observer", "event_owner", "event_manager", "event_moderator", "event_observer", "event_task_author", "event_analyst", "event_jury", "event_content", "event_teams", "event_lab_operator", "event_communications"],
    role: ["0", "1", "2"],
    start_mode: [
        "0",
        "1"
    ],
    // A number is a kind of a part; a word is a kind of a report.
    kind: ["0", "1", "problem", "appeal"],
    outcome: ["0", "1", "2", "3", "4", "5"],
    rule: ["foreign_flag", "no_work", "rare_wrong", "report", "manual"],
    why: ["role"],
    // Not a name of the backend: «points» of a withdrawn question (see journalChanges).
    solved_points: ["keep", "void"],
    decision: [
        "accepted",
        "rejected"
    ],
    open_mode: [
        "0",
        "1",
        "2",
        "3",
        "4"
    ],
    status: [
        "pending",
        "approved",
        "rejected",
        "none",
        "open",
        "decided",
        "withdrawn",
        "answered"
    ],
    trigger: [
        "registration_open_completed",
        "registration_approval_submitted",
        "after_approval",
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
export const FACT_KEYS = ["file","protected","version","enabled","required","team_id","published","hidden","role","captain_id","unmailed","title","status","solved","infrastructure_allowed","hint_costs_set","device","challenge_id","blocks","agree_text","agree_align","agreed_text","archive_at","admitted_manually","trigger","to_team","times_restored","times_lost","teams_formed","teams","tasks","sort_order","points","person","open_at","new_account","members","max_flag_attempts","max_choice_attempts","partial_points","points_elementary","points_trivial","points_easy","points_medium","points_hard","points_insane","points_expert","left_event","invited","include_future","hints_enabled","hints_changed","formed","close_at","batch","assigned","archive_at_restored","attempts_rejected","fields_changed","name_changed","renamed","replaced_by","rows","captain","hints_disabled","after_count","allow_pseudonyms","board_view","part_names_before_open","countdown_finish_minutes","countdown_finish_mode","countdown_show_finish","countdown_show_start","footer_signature_changed","hint_charge_mode","lab_policy_changed","max_team_size","max_teams","min_team_size","participants_visibility","participation","preview_description_changed","preview_picture_changed","registration","results_banner_changed","results_chart_enabled","results_chart_teams","results_freeze_enabled","results_freeze_end_mode","results_freeze_minutes","results_live_freeze","results_opened","results_rows_limit","scoreboard_visibility","show_difficulty","show_tags","stand_teardown_minutes","task_reveal_mode","theme_changed","available_from","finish_at","join_policy","manual_finish_at","publish_at","start_at","tag_changed","withdraw_at","floor_percent","forced","min_percent","bonus_first","bonus_second","bonus_third","mode","open_mode","open_after_minutes","close_after_minutes","modules","decision","accept_now","added_team_ids","removed_team_ids","closes_at","opens_at","closes_with_event","opens_with_event","keep_readable","kind","returnable","start_mode","reason_code","fields","remind","people","withdrawn","review","state","answers_judged","answers_restored","count","event_exercise_id","excluded","for_existing","hints_refunded","minutes","opened_at","outcome","rating_weight","rule","self","stands_not_ready","start_anyway","suspended","task_id","teams_informed","teams_newly_solved","teams_unsolved","unpublished_tasks","until","until_at","user_id","why","solved_points","staff_role","started_at","end_at","self_appointed","invitations_moved","channels","recipients","captains_told","results_freeze_start_mode","results_freeze_at","results_last_answer_shown"];

const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const isID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// What stands for an id the server gave no name to: the thing was deleted.
export function missingName(key: string): string {
    if (key === "team_id" || key === "to_team" || key === "teams" || key === "added_team_ids" || key === "removed_team_ids") return t("manage.eventJournal.deleted.team");
    if (key === "captain_id" || key === "captain" || key === "person" || key === "user_id" || key === "replaced_by" || key === "assigned") return t("manage.eventJournal.deleted.person");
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
        return shortDateTime(value);
    }
    if (typeof value === "string" && isID.test(value)) return labels[value] ?? missingName(key);
    return String(value);
}

const isWord = (value: unknown) => typeof value === "string" && !/^\d+$/.test(value);

export type JournalChange = {key: string; name: string; before: unknown; after: unknown; hasBefore: boolean};

// What changed: the facts whose value differs; a fact that only the new state has is shown as set.
export function journalChanges(entry: Pick<JournalEntry, "Before" | "After">): JournalChange[] {
    const keys = [...new Set([...Object.keys(entry.Before), ...Object.keys(entry.After)])];
    // «mode» is a stage's mode or a scoring mode; only an entry about scoring has the minimum beside it.
    const scoring = keys.includes("min_percent");
    return keys
        .filter(key => !HIDDEN_KEYS.has(key) && JSON.stringify(entry.Before[key]) !== JSON.stringify(entry.After[key]))
        .map(key => {
            // «points» is a number of points, or what a withdrawn question does with the solves.
            const fact = scoring && key === "mode" ? "scoring_mode" : key === "points" && typeof entry.After[key] === "string" ? "solved_points"
                : key === "role" && isWord(entry.After[key] ?? entry.Before[key]) ? "staff_role" : key;
            return {key: fact, name: factLabel(fact), before: entry.Before[key], after: entry.After[key], hasBefore: key in entry.Before};
        });
}

export function changeText(change: JournalChange, labels: Labels = {}): string {
    // Going back to the check of the system is a verdict too: after it, «nothing was set» has its own words.
    const after = change.key === "decision" && change.after === "automatic" ? t("manage.eventJournal.value.decision.automatic") : valueWord(change.key, change.after, labels);
    const before = change.hasBefore ? valueWord(change.key, change.before, labels) : null;
    if (after === UNKNOWN || before === UNKNOWN) return t("manage.eventJournal.unknownChanged", {name: change.name});
    // A word of «nothing was set» before (an answer without a verdict) leaves only the new value.
    if (before === null || before === "") return t("manage.eventJournal.set", {name: change.name, value: after});
    return t("manage.eventJournal.changed", {name: change.name, from: before, to: after});
}
