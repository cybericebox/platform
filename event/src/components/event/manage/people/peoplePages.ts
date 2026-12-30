import {getManageParticipantsTable, type ManageParticipantCounts} from "@/api/manageParticipants";
import {getManageTeamsTable} from "@/api/manageTeams";
import type {ListPage, ListQuery} from "@ui/table/useIndexList";
import type {TableFilter} from "../tableFilterModel";
import {buildPeople, teamFromView, type Person, type Team} from "./peopleModel";

// The page of people reads its two lists page by page: the server searches, filters, sorts and counts.

export const personLabel = (person: Person) => person.name || person.email;
export const captainName = (team: Team) => {
    const found = [...team.members, ...team.pending].find(person => person.id === team.captainID);
    return found ? personLabel(found) : "";
};
const any = (key: string, values: string[] | undefined): TableFilter[] => values?.length ? [{Key: key, Op: "any", Values: values}] : [];
const attention: TableFilter = {Key: "@attention", Op: "bool", Value: true};
const personSorts: Record<string, string> = {who: "@name", team: "@team", note: "@state"};
const teamSorts: Record<string, string> = {team: "@name", members: "@members", captain: "@captain", note: "@status"};
const order = (sorts: Record<string, string>, query: ListQuery) => sorts[query.sortBy] ? {key: sorts[query.sortBy], desc: query.sortDir === "desc"} : null;
// Rejected applications are not part of the page.
const statuses = [1, 2] as const;

export async function peoplePage(eventID: string, query: ListQuery, onlyProblems: boolean): Promise<ListPage<Person>> {
    const filters = [...any("@state", query.bag.state?.v), ...any("@inTeam", query.bag.team?.v), ...(onlyProblems ? [attention] : [])];
    const page = await getManageParticipantsTable(eventID, {search: query.search, filters, sort: order(personSorts, query), statuses}, query.page, query.pageSize);
    return {Items: buildPeople(page.Items, []), Total: page.Total};
}

export async function teamPage(eventID: string, query: ListQuery, onlyProblems: boolean): Promise<ListPage<Team>> {
    const admission = query.bag.admission?.v.map(value => value === "not" ? "notAdmitted" : value);
    const filters = [...any("@status", admission), ...(onlyProblems ? [attention] : [])];
    const page = await getManageTeamsTable(eventID, {search: query.search, filters, sort: order(teamSorts, query)}, query.page, query.pageSize);
    return {Items: page.Items.map(teamFromView), Total: page.Total};
}

// How many need attention in all, with the counts of the event.
export async function peopleAttention(eventID: string): Promise<{count: number; counts?: ManageParticipantCounts}> {
    const page = await getManageParticipantsTable(eventID, {filters: [attention], statuses}, 1, 1);
    return {count: page.Total, counts: page.Counts};
}

// Everyone added who has not answered yet, by account.
export async function unanswered(eventID: string): Promise<Set<string>> {
    const found = new Set<string>();
    for (let page = 1; page <= 40; page++) {
        const answer = await getManageParticipantsTable(eventID, {filters: any("@state", ["invited"]), statuses}, page, 100);
        for (const person of buildPeople(answer.Items, [])) if (person.state === "invited") found.add(person.id);
        if (page * 100 >= answer.Total) break;
    }
    return found;
}

export const teamAttention = async (eventID: string) => (await getManageTeamsTable(eventID, {filters: [attention]}, 1, 1)).Total;
