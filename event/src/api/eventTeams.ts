import {z} from "zod";
import {t} from "@/i18n/t";
import {participantFormSchema, type ParticipantForm} from "@/api/manageParticipantForm";
import type {ParticipantAnswers} from "@/api/participantForm";
import {readApiError, readApiErrorCode, readRetryAfter} from "@/api/apiErrors";
import {requireApiOrigin} from "@/utils/origins";

export class EventTeamError extends Error {
    constructor(readonly status: number, readonly code?: number, readonly retryAfter?: number, readonly context?: Record<string, unknown>) {
        super(`Event team request failed: ${status}`);
    }
}

async function send(eventID: string, path: string, body: Record<string, unknown>, method = "POST"): Promise<Response> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/teams${path}`, {
        method,
        credentials: "include",
        cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json"},
        body: JSON.stringify(body),
    });
    if (!response.ok) {
        const {code, context} = await readApiError(response);
        throw new EventTeamError(response.status, code, readRetryAfter(response), context);
    }
    return response;
}

// Role follows the backend TeamRole: 0 = captain, 1 = member.
export const TeamRole = {Captain: 0, Member: 1} as const;
// Pending marks an invitee who has not accepted the team invitation yet.
// A pending invitee has no name yet (the server sends it empty): show “Invited”, never a blank.
// UserID comes only to the captain (their actions need it); for anyone else it is "" for the other people.
const memberSchema = z.object({UserID: z.string().uuid().optional().transform(value => value ?? ""), DisplayName: z.string(), Role: z.number().int(), Own: z.boolean(), Pending: z.boolean().nullish().transform(value => value ?? false)})
    .transform(member => ({...member, DisplayName: member.DisplayName.trim() || t(member.Pending ? "participation.team.invitedName" : "participation.team.unnamed")}));
export type TeamMember = z.infer<typeof memberSchema>;

export async function getOwnTeamMembers(eventID: string): Promise<TeamMember[]> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/teams/mine/members`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw new EventTeamError(response.status, await readApiErrorCode(response), readRetryAfter(response));
    return z.object({Data: memberSchema.array().nullish().transform(value => value ?? [])}).parse(await response.json()).Data;
}

// Roster actions follow the join period: an event that closes joining at the start freezes the roster
// there (RosterLocked after), a rolling event keeps it open until it finishes.
export async function leaveEventTeam(eventID: string): Promise<void> {
    await send(eventID, "/mine/leave", {});
}
// The captain confirms the roster: it closes for good and the team gets its tasks.
export async function formEventTeam(eventID: string): Promise<void> {
    await send(eventID, "/mine/form", {});
}
export async function renameEventTeam(eventID: string, teamID: string, name: string): Promise<void> {
    await send(eventID, `/${encodeURIComponent(teamID)}`, {Name: name}, "PUT");
}
// How long a freshly issued join link stays valid (backend JoinCodeExpiry).
export type JoinLinkExpiry = "none" | "day" | "week" | "start";
export const joinLinkExpiries: JoinLinkExpiry[] = ["none", "day", "week", "start"];

export async function regenerateEventTeamCode(eventID: string, teamID: string, expiry: JoinLinkExpiry): Promise<void> {
    await send(eventID, `/${encodeURIComponent(teamID)}/join-code`, {Expiry: expiry});
}
export async function transferEventTeamCaptain(eventID: string, teamID: string, userID: string): Promise<void> {
    await send(eventID, `/${encodeURIComponent(teamID)}/captain`, {UserID: userID});
}
export async function kickEventTeamMember(eventID: string, teamID: string, userID: string): Promise<void> {
    await send(eventID, `/${encodeURIComponent(teamID)}/members/${encodeURIComponent(userID)}/kick`, {});
}
export async function disbandEventTeam(eventID: string, teamID: string): Promise<void> {
    await send(eventID, `/${encodeURIComponent(teamID)}`, {}, "DELETE");
}

export const createEventTeam = async (eventID: string, name: string, fields: ParticipantAnswers = {}) => {await send(eventID, "", {Name: name, Fields: fields});};
export const joinEventTeam = async (eventID: string, joinCode: string) => {await send(eventID, "/join", {JoinCode: joinCode});};

// Captain only; editable fields until the event finishes. W3 builds the UI.
export async function updateOwnTeamFields(eventID: string, teamID: string, fields: ParticipantAnswers): Promise<void> {
    await send(eventID, `/${encodeURIComponent(teamID)}/fields`, {Fields: fields}, "PUT");
}

export async function getSelfTeamFields(): Promise<ParticipantForm | null> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/self/team-fields`, {credentials: "include", cache: "no-store"});
    if (response.status === 404) return null;
    if (!response.ok) throw new EventTeamError(response.status, await readApiErrorCode(response), readRetryAfter(response));
    // An event that asks its teams nothing answers with no data.
    return z.object({Data: participantFormSchema.nullish()}).parse(await response.json()).Data ?? null;
}
