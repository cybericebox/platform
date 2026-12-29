import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {getManageParticipants, type ManageParticipant} from "@/api/manageParticipants";
import {getManageTeams, type ManageTeam} from "@/api/manageTeams";
import {requireApiOrigin} from "@/utils/origins";

// The calls of the page of people that the other manage pages do not make: correct the address of an added person, move a person to another team, replace a person in a team, read the log of actions.

async function send(eventID: string, path: string, method: "PUT" | "POST", payload?: unknown): Promise<unknown> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) throw await manageApiError(response);
    return response.status === 204 ? null : response.json().catch(() => null);
}

const part = encodeURIComponent;

// The invitation of this person goes to another address (the old link stops working); sendEmails false moves it without mail.
export async function changeInvitationEmail(eventID: string, userID: string, email: string, sendEmails = true): Promise<void> {
    await send(eventID, `participants/${part(userID)}/invitation/email`, "PUT", {Email: email, SendEmails: sendEmails});
}

export async function moveParticipantToTeam(eventID: string, userID: string, teamID: string): Promise<void> {
    await send(eventID, `participants/${part(userID)}/team/${part(teamID)}`, "PUT");
}

export type ReplaceMemberInput = {Email: string; FirstName?: string; LastName?: string; SendEmail?: boolean; AcceptNow?: boolean};
const replaceSchema = z.object({UserID: z.string().uuid(), Captain: z.boolean(), Accepted: z.boolean()});
export type ReplaceMemberResult = z.infer<typeof replaceSchema>;

// The old person leaves the team (and with it the stands, the VPN profile and the lab client of the event); the person of
// this address takes the place, the captain's place included. The answer is the same whether the address had an account.
export async function replaceTeamMember(eventID: string, teamID: string, userID: string, input: ReplaceMemberInput): Promise<ReplaceMemberResult> {
    const body = await send(eventID, `teams/${part(teamID)}/members/${part(userID)}/replace`, "PUT", input);
    return z.object({Data: replaceSchema}).parse(body).Data;
}

// truncated: the event has more than can be read at once, so whoever shows it must say so.
export type PeopleData = {participants: ManageParticipant[]; teams: ManageTeam[]; truncated?: boolean};
const pageSize = 100;
// A hall holds hundreds of people, not tens of thousands: the page loads everyone once and searches in memory.
const pageLimit = 40;
export const PEOPLE_LIMIT = pageSize * pageLimit;

export async function loadPeople(eventID: string, withTeams: boolean): Promise<PeopleData> {
    const participants: ManageParticipant[] = [];
    let cursor: string | null = null;
    let truncated = false;
    for (let page = 0; page < pageLimit; page++) {
        const result = await getManageParticipants(eventID, {}, cursor, pageSize);
        participants.push(...result.Items);
        if (!result.NextCursor) break;
        cursor = result.NextCursor;
        truncated ||= page === pageLimit - 1;
    }
    const teams = withTeams ? await loadTeams(eventID, () => {truncated = true;}) : [];
    return {participants, teams, truncated};
}

// Every team: the choice of where to move a person.
export async function loadTeams(eventID: string, onTruncated?: () => void): Promise<ManageTeam[]> {
    const teams: ManageTeam[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < pageLimit; page++) {
        const result = await getManageTeams(eventID, cursor, {}, pageSize);
        teams.push(...result.Items);
        if (!result.NextCursor) break;
        cursor = result.NextCursor;
        if (page === pageLimit - 1) onTruncated?.();
    }
    return teams;
}
