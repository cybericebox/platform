import {getLocale} from "@/utils/language";
import type {CaseFact, CaseItem, Outcome} from "@/api/manageFairplay";
import {t} from "@/i18n/t";

// Neutral words only: the log lists facts and a time line, it never says who is to blame.
const known = (key: string, raw: string) => { const text = t(key); return text === key ? raw : text; };
export const ruleLabel = (rule: string) => known(`manage.fairplay.rule.${rule}`, rule);
export const outcomeLabel = (outcome: number | null) => outcome === null ? "" : known(`manage.fairplay.outcome.${outcome}`, String(outcome));
export const outcomeAction = (outcome: Outcome) => t(`manage.fairplay.action.${outcome}`);
export const levelLabel = (level: CaseItem["Level"]) => t(level === "strong" ? "manage.fairplay.level.strong" : "manage.fairplay.level.check");

export const when = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleString(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"}) : "";

export function durationText(seconds: number | null): string {
    if (seconds === null) return "";
    const value = Math.abs(Math.round(seconds));
    const minutes = Math.floor(value / 60), rest = value % 60;
    return minutes ? t("manage.fairplay.minutesSeconds", {minutes, seconds: rest}) : t("manage.fairplay.seconds", {seconds: rest});
}

// One fact in a sentence. The teams of the case and the task names come from the page.
export function factText(fact: CaseFact, names: {team: (id: string | null) => string; task: (id: string | null) => string; subject: string}, erased = false): string {
    // After the retention period the payload is empty: nothing is read from it.
    if (erased && fact.Kind === "rare_wrong_shared") return t("manage.fairplay.fact.rareWrongErased");
    if (erased && fact.Kind === "report_filed") return t("manage.fairplay.fact.report");
    const payload = fact.Payload;
    const text = (key: string) => typeof payload[key] === "string" ? payload[key] as string : "";
    if (fact.Kind === "foreign_flag_sent") return t("manage.fairplay.fact.foreignFlag", {team: names.subject, task: names.task(fact.ChallengeID)});
    if (fact.Kind === "rare_wrong_shared") return t("manage.fairplay.fact.rareWrong", {value: text("value"), first: names.team(text("first_team_id") || null), at: when(text("first_at") || null), second: names.team(text("second_team_id") || null)});
    if (fact.Kind === "report_filed") return t(text("kind") === "appeal" ? "manage.fairplay.fact.appeal" : "manage.fairplay.fact.problem");
    return fact.Kind;
}
