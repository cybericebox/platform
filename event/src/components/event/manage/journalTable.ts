"use client";

import {useEffect} from "react";
import type {Cond, FilterBag, FilterDef} from "@ui/table/filters";
import {chosen, isComplete} from "@ui/table/filters";
import {parseLocalDate} from "@/components/ui/dateTimePicker";
import {useT} from "@/i18n/useT"
import {useManager} from "./ManagerShell";
import {journalFiltersFromParams} from "./journalViews";
import {useJournalOptions} from "./journalShared";

// The filters both journal tables share: team (or solo participant), team member, task and period of days.
export function useJournalDefs(): FilterDef[] {
    const t = useT()
    const teamMode = useManager().event.Participation === 1;
    const options = useJournalOptions();
    // The first option of each list is “all of them”, which a filter does not need.
    const one = (key: string, label: string, list: {value: string; label: string}[]): FilterDef => ({key, label, type: "choice", ops: ["in"], single: true, options: list.slice(1)});
    return [
        one("team", teamMode ? t("manage.attempts.team") : t("manage.attempts.participant"), options.teams),
        ...(teamMode ? [one("participant", t("manage.attempts.participant"), options.participants)] : []),
        one("task", t("manage.attempts.challenge"), options.challenges),
        {key: "at", label: t("manage.attempts.col.period"), type: "date"},
    ];
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nextDay = (day: string) => {
    const date = parseLocalDate(day);
    if (!date) return "";
    date.setDate(date.getDate() + 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

// The chosen days as wall-clock bounds: the first day from its midnight, the last one to the midnight after it.
export function dayPeriod(cond: Cond | undefined): {from: string; to: string} {
    if (!isComplete(cond)) return {from: "", to: ""};
    const [first = "", last = ""] = cond.v;
    const from = cond.op === "before" ? "" : first;
    const to = cond.op === "before" ? first : cond.op === "between" ? last : "";
    return {from: parseLocalDate(from) ? `${from}T00:00` : "", to: nextDay(to) ? `${nextDay(to)}T00:00` : ""};
}

export function journalQuery(bag: FilterBag) {
    const id = (key: string) => {
        const value = chosen(bag, key)[0];
        return value && uuidPattern.test(value) ? value : null;
    };
    return {teamID: id("team"), participantID: id("participant"), challengeID: id("task"), ...dayPeriod(bag.at)};
}

// A link to the journal names its filters as it always has (?teamId=…&participantId=…&challengeId=…&correct=…&from=…&to=…):
// they become the chosen filters of the table, and the address keeps the table's own names.
const linkNames = ["teamId", "participantId", "challengeId", "correct", "from", "to"];
export function useLinkedFilters(bag: FilterBag, setBag: (next: FilterBag) => void) {
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (!linkNames.some(name => params.has(name))) return;
        const linked = journalFiltersFromParams(Object.fromEntries(params));
        const next: FilterBag = {...bag};
        if (linked.teamID) next.team = {op: "in", v: [linked.teamID]};
        if (linked.participantID) next.participant = {op: "in", v: [linked.participantID]};
        if (linked.challengeID) next.task = {op: "in", v: [linked.challengeID]};
        const correct = params.get("correct");
        if (correct !== null) next.correct = {op: "in", v: [correct === "1" || correct === "true" ? "yes" : "no"]};
        const from = linked.from?.slice(0, 10), to = linked.to?.slice(0, 10);
        if (from) next.at = to ? {op: "between", v: [from, to]} : {op: "after", v: [from]};
        else if (to) next.at = {op: "before", v: [to]};
        linkNames.forEach(name => params.delete(name));
        const query = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
        setBag(next);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
