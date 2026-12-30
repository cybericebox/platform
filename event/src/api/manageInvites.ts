import {z} from "zod";
import {manageApiError} from "@/api/manage";
import type {ParticipantAnswers} from "@/api/participantForm";
import {requireApiOrigin} from "@/utils/origins";
import {list} from "@/api/wire";

const nilUUID = "00000000-0000-0000-0000-000000000000";

// Fields prefill the person's participant form answers (CSV import).
export type InvitationEntry = {Email?: string; /** A person found by the search, instead of an address. */ UserID?: string; FirstName?: string; LastName?: string; Fields?: ParticipantAnswers};
export type InvitationCode = "email_invalid" | "already_participant" | "excluded_by_jury" | "account_unavailable" | "staff_cannot_participate" | "fields_invalid" | "failed";
/** Pending: no account set up yet, so the person still has to answer the letter. */
export type InvitationResult = {Email: string; UserID: string | null; Code: InvitationCode | null; Field?: string; Skipped?: boolean; Pending?: boolean; /** Was removed, refused or left; adding brings them back. */ Returning?: boolean};

const invitationResultSchema = z.object({Email: z.string(), UserID: z.string(), Error: z.string(), Code: z.string().optional(), Field: z.string().optional(), Skipped: z.boolean().optional(), Pending: z.boolean().optional(), Returning: z.boolean().optional()});

function invitationCode(result: z.infer<typeof invitationResultSchema>): InvitationCode | null {
    if (!result.Error && !result.Code) return null;
    const code = result.Code as InvitationCode | undefined;
    return code && ["email_invalid", "already_participant", "excluded_by_jury", "account_unavailable", "staff_cannot_participate", "fields_invalid", "failed"].includes(code) ? code : "failed";
}

async function post(eventID: string, path: string, payload: unknown): Promise<unknown> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json"},
        body: JSON.stringify(payload),
    });
    if (!response.ok) throw await manageApiError(response);
    return response.json();
}

// Invites people to the event (or to a team): names are optional and prefill
// the pending account the invitation creates for an unknown address.
// sendEmails false creates the same invitations without any email: people accept on the event site.
export async function sendInvitations(eventID: string, entries: InvitationEntry[], teamID?: string, sendEmails = true, acceptNow = false, dryRun = false): Promise<InvitationResult[]> {
    const target = teamID ? `teams/${encodeURIComponent(teamID)}/invitations` : "participants/invitations";
    // A check has its own address: a server without it refuses, where a flag it does not know would really add.
    const path = dryRun ? `${target}/check` : target;
    const data = z.object({Data: list(invitationResultSchema)}).parse(await post(eventID, path, {Entries: entries, SendEmails: sendEmails, ...(acceptNow ? {AcceptNow: true} : {})})).Data;
    return data.map(result => ({Email: result.Email, UserID: result.UserID === nilUUID ? null : result.UserID, Code: invitationCode(result), ...(result.Field ? {Field: result.Field} : {}), ...(result.Skipped ? {Skipped: true} : {}), ...(result.Pending ? {Pending: true} : {}), ...(result.Returning ? {Returning: true} : {})}));
}

export type BatchTeamMember = {Email?: string; UserID?: string; FirstName?: string; LastName?: string; Fields?: ParticipantAnswers};
export type BatchTeam = {Name: string; CaptainEmail?: string; CaptainUserID?: string; Members: BatchTeamMember[]; Fields?: ParticipantAnswers};

const batchResultSchema = z.object({
    Issues: list(z.object({Team: z.number().int(), Email: z.string().nullish().transform(value => value ?? ""), UserID: z.string().optional(), Code: z.string(), Field: z.string().optional()})),
    Teams: list(z.object({ID: z.string().uuid(), Name: z.string(), Created: z.boolean()})),
    Assigned: z.number().int(), Invited: z.number().int(), Unchanged: z.number().int(),
    NotSent: z.array(z.string()).nullish().transform(value => value ?? []),
    NotSentUserIDs: list(z.string()).optional(),
    PendingEmails: list(z.string()).optional(),
    PendingUserIDs: list(z.string()).optional(),
    Returning: list(z.object({Email: z.string().optional(), UserID: z.string().optional()})).optional(),
});
export type BatchTeamsResult = z.infer<typeof batchResultSchema>;
export type BatchTeamIssue = BatchTeamsResult["Issues"][number];

// Creates teams with their members in one transaction. With any issue nothing
// is written and Issues says what to fix; dryRun only validates and counts.
// csvImport checks form fields by type only: required ones may stay blank.
export async function createManageTeams(eventID: string, teams: BatchTeam[], dryRun = false, csvImport = false, sendEmails = true): Promise<BatchTeamsResult> {
    return z.object({Data: batchResultSchema}).parse(await post(eventID, dryRun ? "teams/batch/check" : "teams/batch", {Teams: teams, Import: csvImport, SendEmails: sendEmails})).Data;
}
