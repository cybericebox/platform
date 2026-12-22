"use client";

import type {AnalyticsPeriod} from "@/api/manageAnalytics";
import {localToISO} from "@/components/ui/dateTimePicker";
import type {FilterDrafts, FilterSpec} from "../tableFilterModel";
import {useTableState} from "../useTableState";

// The one row of filters of the analytics pages: period, team (or participant) and task. It lives in the address
// (?from=&to=&team=&task=), so it stays when one moves between the pages or sends a link.
const specs: FilterSpec[] = [
    {key: "team", param: "team", kind: "one", label: ""},
    {key: "task", param: "task", kind: "one", label: ""},
    {key: "at", param: "from", toParam: "to", kind: "date", label: ""},
];

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useAnalyticsFilters() {
    const table = useTableState(specs, {key: "", desc: false}, {filtersOnly: true});
    const id = (key: string) => {
        const value = table.drafts[key]?.values?.[0];
        return value && uuidPattern.test(value) ? value : null;
    };
    const from = table.drafts.at?.from ?? "", to = table.drafts.at?.to ?? "";
    const period: AnalyticsPeriod = {from: localToISO(from) || null, to: localToISO(to) || null};
    const change = (patch: FilterDrafts) => table.setDrafts({...table.drafts, ...patch});
    return {
        period, from, to, team: id("team"), task: id("task"),
        setTeam: (value: string) => change({team: {values: value ? [value] : []}}),
        setTask: (value: string) => change({task: {values: value ? [value] : []}}),
        setPeriod: (next: {from?: string; to?: string}) => change({at: next}),
    };
}
export type AnalyticsFilters = ReturnType<typeof useAnalyticsFilters>;

// A link to another page of the analytics keeps the filters.
export function withFilters(path: string, filters: AnalyticsFilters): string {
    const query = new URLSearchParams();
    for (const [name, value] of [["from", filters.period.from], ["to", filters.period.to], ["team", filters.team], ["task", filters.task]] as const) if (value) query.set(name, value);
    const text = query.toString();
    return text ? `${path}?${text}` : path;
}
