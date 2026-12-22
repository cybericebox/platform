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
const pageSchema = z.object({Items: z.array(journalEntrySchema).nullish().transform(value => value ?? []), NextCursor: id.nullish().transform(value => value ?? null), Labels: z.record(z.string(), z.string()).nullish().transform(value => value ?? {})});
export type JournalPage = z.infer<typeof pageSchema>;

// Period bounds are the date-time picker's wall-clock values in the viewer's time zone; "" = no bound.
export type JournalFilters = {actorID: string | null; group: string | null; objectType: string | null; objectID: string | null; from: string; to: string};
export const emptyJournalFilters: JournalFilters = {actorID: null, group: null, objectType: null, objectID: null, from: "", to: ""};
export const JOURNAL_PAGE_SIZE = 50;

export function journalQueryParams(filters: JournalFilters, cursor: string | null, pageSize = JOURNAL_PAGE_SIZE): URLSearchParams {
    const params = new URLSearchParams({pageSize: String(pageSize)});
    if (filters.actorID) params.set("actorId", filters.actorID);
    if (filters.group) params.set("action", filters.group);
    if (filters.objectType) params.set("objectType", filters.objectType);
    if (filters.objectID) params.set("objectId", filters.objectID);
    const from = localToISO(filters.from), to = localToISO(filters.to);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (cursor) params.set("cursor", cursor);
    return params;
}

export async function getEventJournal(eventID: string, filters: JournalFilters, cursor: string | null): Promise<JournalPage> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/journal?${journalQueryParams(filters, cursor)}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: pageSchema}).parse(await response.json()).Data;
}
