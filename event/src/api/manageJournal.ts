import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {requireApiOrigin} from "@/utils/origins";
import {localToISO} from "@/components/ui/dateTimePicker";

// The log of the organizers' actions of an event: GET /events/{id}/manage/journal (newest first, by cursor).
const id = z.string().uuid();
const facts = z.record(z.string(), z.unknown()).nullish().transform(value => value ?? {});

export const journalEntrySchema = z.object({
    ID: id, At: z.string(),
    // null: the platform changed it on its own.
    ActorID: id.nullish().transform(value => value ?? null),
    ActorName: z.string().nullish().transform(value => value ?? ""),
    // "group.verb": the part before the dot is the group a filter may name.
    Action: z.string(),
    ObjectType: z.string().nullish().transform(value => value ?? ""),
    ObjectID: id.nullish().transform(value => value ?? null),
    ObjectLabel: z.string().nullish().transform(value => value ?? ""),
    Before: facts, After: facts,
    Reason: z.string().nullish().transform(value => value ?? ""),
});
export type JournalEntry = z.infer<typeof journalEntrySchema>;
// Labels: the server's names for the ids the entries mention (a team, a task, a person); an id without one was deleted.
const pageSchema = z.object({Items: z.array(journalEntrySchema).nullish().transform(value => value ?? []), NextCursor: id.nullish().transform(value => value ?? null), Labels: z.record(z.string(), z.string()).nullish().transform(value => value ?? {}),
    // The first page only: how many entries the filters match, and everybody who has acted in the event.
    Total: z.number().int().nullish().transform(value => value ?? null),
    Actors: z.array(z.object({ID: id, Name: z.string()})).nullish().transform(value => value ?? [])});
export type JournalPage = z.infer<typeof pageSchema>;

// Period bounds are the date-time picker's wall-clock values in the viewer's time zone; "" = no bound.
// Several people and several actions (groups or single actions) at once: any of them matches.
export type JournalFilters = {search: string; actorIDs: string[]; groups: string[]; objectType: string | null; objectID: string | null; from: string; to: string; oldestFirst: boolean};
export const emptyJournalFilters: JournalFilters = {search: "", actorIDs: [], groups: [], objectType: null, objectID: null, from: "", to: "", oldestFirst: false};
export const JOURNAL_PAGE_SIZE = 50;

export function journalQueryParams(filters: JournalFilters, cursor: string | null, pageSize = JOURNAL_PAGE_SIZE): URLSearchParams {
    const params = new URLSearchParams({pageSize: String(pageSize)});
    if (filters.search.trim()) params.set("q", filters.search.trim());
    for (const actor of filters.actorIDs) params.append("actorId", actor);
    for (const group of filters.groups) params.append("action", group);
    if (filters.oldestFirst) params.set("sortDir", "asc");
    if (filters.objectType) params.set("objectType", filters.objectType);
    if (filters.objectID) params.set("objectId", filters.objectID);
    const from = localToISO(filters.from), to = localToISO(filters.to);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (cursor) params.set("cursor", cursor);
    return params;
}

// A page from a cursor (null: the newest): Total and the people who have acted come with the first one.
export async function getEventJournal(eventID: string, filters: JournalFilters, cursor: string | null, pageSize = JOURNAL_PAGE_SIZE): Promise<JournalPage> {
    const params = journalQueryParams(filters, cursor, pageSize);
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/journal?${params}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: pageSchema}).parse(await response.json()).Data;
}
