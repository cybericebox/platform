import {z} from "zod";
import {manageApiError} from "@/api/manage";
import type {TableFilter, TableSort} from "@/components/event/manage/tableFilterModel";
import {requireApiOrigin} from "@/utils/origins";
import {list} from "@/api/wire";

const id = z.string().uuid();
export const participantSchema = z.object({
    UserID: id, Name: z.string(), Email: z.string(),
    Pseudonym: z.string().nullish().transform(value => value ?? ""),
    DisplayName: z.string().nullish().transform(value => value ?? ""),
    TeamID: id.nullable(), TeamName: z.string().nullish().transform(value => value ?? ""),
    Hidden: z.boolean(), Invited: z.boolean().nullish().transform(value => value ?? false),
    InvitedToTeam: z.boolean().nullish().transform(value => value ?? false), InvitedTeamID: id.nullable().default(null),
    InvitedTeamName: z.string().nullish().transform(value => value ?? ""),
    InvitationSentAt: z.string().nullable().default(null), InvitationExpired: z.boolean().nullish().transform(value => value ?? false),
    // The event is not published yet: the invitation starts working after publication (InvitationExpired is false then).
    InvitationAwaitingPublication: z.boolean().nullish().transform(value => value ?? false),
    Status: z.union([z.literal(1), z.literal(2), z.literal(3)]), CreatedAt: z.string(), DecidedAt: z.string().nullable(),
    Answers: z.record(z.string(), z.unknown()).nullish().transform(value => value ?? {}),
    // ErasedAnswers: questions whose answers were removed after their retention period; they read «deleted» and are not asked again.
    ErasedAnswers: z.array(z.string()).nullish(),
    // When an added person first agreed (or came in); null = added and not answered yet. An older backend sends none.
    ConfirmedAt: z.string().nullable().optional(),
    // How many required registration fields are unfilled (0 = complete or not asked).
    FieldsMissing: z.number().int().nullish().transform(value => value ?? 0),
    // What became of the mail of a pending invitation: none, waiting, accepted (our mail server took it; nothing says it was
    // read), deferred, failed; "" for any other row. An older backend sends none of it.
    InvitationMail: z.string().nullish().transform(value => value ?? ""),
    // The last request on the event and the last laboratory access (VPN or proxy); null = never.
    LastSeenAt: z.string().nullish().transform(value => value ?? null),
    LastLabAt: z.string().nullish().transform(value => value ?? null),
    // The captain of their team: said by the paged list and, as the role, by the card of one person.
    Captain: z.boolean().nullish(),
    TeamRole: z.number().int().nullish(),
});
// NotRegistered: invited, the account is not created yet; MailFailed: the letter did not go out.
const countsSchema = z.object({Participants: z.number().int(), Applications: z.number().int(), Invitations: z.number().int(), NotRegistered: z.number().int().nullish().transform(value => value ?? 0), MailFailed: z.number().int().nullish().transform(value => value ?? 0)});
const pageSchema = z.object({Items: list(participantSchema), Total: z.number().int(), NextCursor: id.optional(), Counts: countsSchema.optional()});
export type ManageParticipant = z.infer<typeof participantSchema>;
export type ManageParticipantsPage = z.infer<typeof pageSchema>;
export type ManageParticipantCounts = z.infer<typeof countsSchema>;
export type ParticipantStatus = ManageParticipant["Status"];
export type ParticipantListKind = "participants" | "applications" | "invitations";

export type ParticipantListFilter = {kind?: ParticipantListKind | null; status?: ParticipantStatus | null; search?: string};

export async function getManageParticipants(eventID: string, filter: ParticipantListFilter, cursor: string | null, pageSize = 20): Promise<ManageParticipantsPage> {
    const api = requireApiOrigin();
    const params = new URLSearchParams({pageSize: String(pageSize)});
    if (filter.kind) params.set("kind", filter.kind);
    if (filter.status) params.set("status", String(filter.status));
    if (filter.search?.trim()) params.set("search", filter.search.trim());
    if (cursor) params.set("cursor", cursor);
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/participants?${params}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: pageSchema}).parse(await response.json()).Data;
}

const tableSchema = z.object({Items: list(participantSchema), Total: z.number().int(), Counts: countsSchema.optional()});
export type ManageParticipantsTablePage = z.infer<typeof tableSchema>;
export type ParticipantsTableRequest = {search?: string; filters?: TableFilter[]; sort?: TableSort | null; statuses?: readonly ParticipantStatus[]};

async function read<T>(eventID: string, path: string, schema: z.ZodType<T>): Promise<T> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}

// Offset mode of the list: the server searches, filters, sorts and cuts the page.
export function getManageParticipantsTable(eventID: string, query: ParticipantsTableRequest, page: number, pageSize: number): Promise<ManageParticipantsTablePage> {
    const params = new URLSearchParams({page: String(page), pageSize: String(pageSize)});
    if (query.search?.trim()) params.set("search", query.search.trim());
    for (const status of query.statuses ?? []) params.append("status", String(status));
    if (query.filters?.length) params.set("filters", JSON.stringify(query.filters));
    if (query.sort) {params.set("sortBy", query.sort.key); params.set("sortDir", query.sort.desc ? "desc" : "asc");}
    return read(eventID, `participants?${params}`, tableSchema) as Promise<ManageParticipantsTablePage>;
}

// One person of the event, for the side panel.
export const getManageParticipant = (eventID: string, userID: string): Promise<ManageParticipant> =>
    read(eventID, `participants/${encodeURIComponent(userID)}`, participantSchema) as Promise<ManageParticipant>;

export async function decideManageParticipant(eventID: string, userID: string, action: "approve" | "reject"): Promise<void> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/participants/${encodeURIComponent(userID)}/${action}`, {
        method: "POST", credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
}

const resendSchema = z.object({UserID: id, Email: z.string(), InvitationSentAt: z.string().nullable(), Skipped: z.boolean().optional()});
export type InvitationResendResult = z.infer<typeof resendSchema>;

export async function resendManageInvitation(eventID: string, userID: string): Promise<InvitationResendResult> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/participants/${encodeURIComponent(userID)}/invitation/resend`, {
        method: "POST", credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: resendSchema}).parse(await response.json()).Data;
}

export async function revokeManageInvitation(eventID: string, userID: string): Promise<void> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/participants/${encodeURIComponent(userID)}/invitation`, {
        method: "DELETE", credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
}

/** A participant's answer changed since it was read (context field: the question). */
export const ANSWERS_CHANGED = 1338;

// Organisers who manage participants: only the changed questions, with what stood there when they were changed.
export async function putManageParticipantAnswers(eventID: string, userID: string, answers: Record<string, unknown>, previous: Record<string, unknown>): Promise<void> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/participants/${encodeURIComponent(userID)}/answers`, {
        method: "PUT", credentials: "include", cache: "no-store", headers: {Accept: "application/json", "Content-Type": "application/json"}, body: JSON.stringify({Answers: answers, Previous: previous}),
    });
    if (!response.ok) throw await manageApiError(response);
}
