import {shortDateTime} from "@ui/table/shortDate";
import type {CaseDetail, CaseFact, CaseItem, Outcome} from "@/api/manageFairplay";
import {t} from "@/i18n/t";
import {getLocale} from "@/utils/language";

// Neutral words only: the log lists facts and a time line, it never says who is to blame.
const known = (key: string, raw: string) => { const text = t(key); return text === key ? raw : text; };
export const ruleLabel = (rule: string) => known(`manage.fairplay.rule.${rule}`, rule);
export const outcomeLabel = (outcome: number | null) => outcome === null ? "" : known(`manage.fairplay.outcome.${outcome}`, String(outcome));
export const outcomeAction = (outcome: Outcome) => t(`manage.fairplay.action.${outcome}`);
export const outcomeHint = (outcome: Outcome) => t(`manage.fairplay.hint.${outcome}`);

const dayOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const clock = (date: Date) => new Intl.DateTimeFormat(getLocale(), {hour: "2-digit", minute: "2-digit"}).format(date);

/** «Сьогодні, 14:32», «Вчора, 18:40», otherwise the date of a table. */
export function when(iso: string | null | undefined, now = new Date()): string {
    if (!iso) return "";
    const date = new Date(iso);
    const days = Math.round((dayOf(now) - dayOf(date)) / 86_400_000);
    if (days === 0) return t("manage.fairplay.today", {time: clock(date)});
    if (days === 1) return t("manage.fairplay.yesterday", {time: clock(date)});
    return shortDateTime(iso, {now});
}

/** Inside one case: the time alone while it is today. */
export function momentText(iso: string, now = new Date()): string {
    const date = new Date(iso);
    return dayOf(date) === dayOf(now) ? clock(date) : shortDateTime(iso, {now});
}

export const subjectOf = (item: Pick<CaseItem, "Teams">) => item.Teams.find(team => team.Role === "subject") ?? item.Teams[0];
export const relatedNames = (item: Pick<CaseItem, "Teams">) => item.Teams.filter(team => team.ID !== subjectOf(item)?.ID).map(team => team.Name).join(", ");

type Words = Pick<CaseItem, "Rule" | "Teams" | "NoAccess" | "NoLab" | "ReportKind" | "AuthorName">;

/** The few words after what happened: whose flag, what of the work is missing, the kind of a report, who wrote it down. */
export function caseNote(item: Words): string {
    switch (item.Rule) {
        case "foreign_flag": return relatedNames(item) ? t("manage.fairplay.note.flagOf", {team: relatedNames(item)}) : "";
        case "no_work": return item.NoAccess && item.NoLab ? t("manage.fairplay.note.both") : item.NoLab ? t("manage.fairplay.note.noLab") : item.NoAccess ? t("manage.fairplay.note.noAccess") : "";
        case "report": return item.ReportKind ? t(`manage.fairplay.note.${item.ReportKind === "appeal" ? "appeal" : "problem"}`) : "";
        case "manual": return item.AuthorName;
        default: return "";
    }
}

/** What the row of a case says, read from its page. */
export function wordsOf(data: CaseDetail): Words {
    const first = data.Facts[0];
    const flag = (key: string) => data.Facts.some(fact => fact.Payload[key] === true);
    return {Rule: data.Rule, Teams: data.Teams, NoAccess: flag("no_access"), NoLab: flag("no_lab"),
        ReportKind: typeof first?.Payload.kind === "string" ? first.Payload.kind : "", AuthorName: first?.Person ?? ""};
}

type Names = {team: (id: string | null) => string; task: (id: string | null) => string};

// One fact in a sentence. The teams of the case and the task names come from the page.
function factText(data: CaseDetail, fact: CaseFact, names: Names): string {
    const erased = data.TextsErased;
    const subject = subjectOf(data)?.Name ?? "";
    const payload = fact.Payload;
    const text = (key: string) => typeof payload[key] === "string" ? payload[key] as string : "";
    const by = (sentence: string) => fact.Person ? t("manage.fairplay.fact.by", {text: sentence, person: fact.Person}) : sentence;
    // After the retention period the payload is empty: nothing is read from it.
    if (fact.Kind === "solved_without_work") {
        if (erased) return t("manage.fairplay.fact.noWorkErased");
        const key = payload.no_access && payload.no_lab ? "noWorkBoth" : payload.no_lab ? "noLab" : "noAccess";
        return t(`manage.fairplay.fact.${key}`, {team: subject, task: names.task(fact.ChallengeID)});
    }
    if (fact.Kind === "rare_wrong_shared") return erased ? t("manage.fairplay.fact.rareWrongErased") : t("manage.fairplay.fact.rareWrong", {value: text("value"), first: names.team(text("first_team_id") || null), at: when(text("first_at") || null), second: names.team(text("second_team_id") || null)});
    if (fact.Kind === "foreign_flag_sent") return by(t("manage.fairplay.fact.foreignFlag", {team: relatedNames(data)}));
    if (fact.Kind === "report_filed") {
        if (data.Rule === "manual") return by(erased ? t("fairplay.textErased") : text("note"));
        if (erased) return t("manage.fairplay.fact.report");
        return t(text("kind") === "appeal" ? "manage.fairplay.fact.appeal" : "manage.fairplay.fact.problem");
    }
    return fact.Kind;
}

/** The facts of a case and the moments around them, oldest first. */
export function caseMoments(data: CaseDetail, names: Names): {at: string; text: string}[] {
    const subject = subjectOf(data);
    const tasks = new Set(data.Facts.map(fact => fact.ChallengeID));
    const moments = data.Events.flatMap(event => {
        const team = names.team(event.TeamID);
        // The subject's own solve is the fact of a case without work, so it is not said twice.
        if (event.Kind === "solved" && event.TeamID === subject?.ID) return [];
        if (event.Kind === "first_open") return [{at: event.At, text: t("manage.fairplay.moment.opened", {team})}];
        return [{at: event.At, text: tasks.has(event.ChallengeID) ? t("manage.fairplay.moment.solved", {team}) : t("manage.fairplay.moment.solvedOwn", {team, task: names.task(event.ChallengeID)})}];
    });
    return [...moments, ...data.Facts.map(fact => ({at: fact.At, text: factText(data, fact, names)}))]
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
