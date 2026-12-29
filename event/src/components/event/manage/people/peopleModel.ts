import type {ManageParticipant} from "@/api/manageParticipants";
import type {ManageTeam} from "@/api/manageTeams";

// The page of people reads two lists (participants, teams) once and works on them in memory: what needs attention, who
// lacks a team.

export type PersonState = "member" | "invited" | "application";
// unknown: a mail was queued once but its record is gone (the retention period), so nothing is known.
export type MailState = "" | "none" | "waiting" | "accepted" | "deferred" | "skipped" | "failed" | "unknown";

export type Person = {
    id: string; name: string; email: string; teamID: string | null; teamName: string; state: PersonState; mail: MailState;
    invitedAt: string | null; answers: Record<string, unknown>; erased?: readonly string[]; stale: boolean; captain: boolean; fieldsMissing: number; expired: boolean; awaitingPublication: boolean;
};

export type Team = {
    id: string; name: string; captainID: string; members: Person[]; pending: Person[]; seats: number; min: number | null;
    admitted: boolean; admittedManually: boolean;
    // The roster is closed (formed); hidden from the ranking; the answers of the team form.
    // reopened: confirmed before and open again, its size being outside the limits until the start.
    formed: boolean; reopened?: boolean; hidden: boolean; fields: Record<string, unknown>; erasedFields?: readonly string[];
    // The jury suspended or excluded the team (empty: neither).
    standing: "" | "suspended" | "excluded";
};

// An invitation that nobody answered for this long is worth a look.
export const staleAfterMs = 24 * 60 * 60 * 1000;

const mailStates: MailState[] = ["none", "waiting", "accepted", "deferred", "skipped", "failed", "unknown"];

export function personName(p: Pick<ManageParticipant, "Name" | "DisplayName" | "Email">): string {
    return p.Name || p.DisplayName || p.Email;
}

export function buildPeople(participants: ManageParticipant[], teams: ManageTeam[], now = Date.now()): Person[] {
    const captains = new Set(teams.map(team => team.CaptainID));
    return participants.filter(p => p.Status !== 3).map(p => {
        // Added by an organiser and not answered yet: seated already (or an old pending invitation).
        const invitedPending = p.Invited && (p.Status === 1 || p.ConfirmedAt === null);
        const state: PersonState = invitedPending ? "invited" : p.Status === 2 ? "member" : "application";
        const sent = p.InvitationSentAt ? Date.parse(p.InvitationSentAt) : NaN;
        const mail = invitedPending ? (mailStates.includes(p.InvitationMail as MailState) ? p.InvitationMail as MailState : p.InvitationSentAt ? "accepted" : "none") : "";
        return {
            id: p.UserID, name: invitedPending ? "" : personName(p), email: p.Email,
            teamID: invitedPending ? p.TeamID ?? p.InvitedTeamID : p.TeamID, teamName: invitedPending ? p.TeamName || p.InvitedTeamName : p.TeamName,
            state, mail, invitedAt: p.InvitationSentAt, answers: p.Answers, erased: p.ErasedAnswers ?? [], captain: state === "member" && (!!p.Captain || p.TeamRole === 0 || captains.has(p.UserID)) && p.TeamID !== null,
            stale: invitedPending && mail !== "failed" && Number.isFinite(sent) && now - sent > staleAfterMs,
            fieldsMissing: p.FieldsMissing, expired: p.InvitationExpired, awaitingPublication: p.InvitationAwaitingPublication,
        };
    });
}

export function buildTeams(teams: ManageTeam[], people: Person[], fallbackMin: number | null = null): Team[] {
    return teams.map(team => {
        // Members come from the people themselves, so a change shown at once (a move) shows in the team too.
        const members = people.filter(person => person.state === "member" && person.teamID === team.ID);
        const pending = people.filter(person => person.state === "invited" && person.teamID === team.ID);
        return {
            id: team.ID, name: team.Name, captainID: team.CaptainID, members, pending, seats: team.MemberCount,
            min: team.MinTeamSize ?? fallbackMin, admitted: team.Admitted, admittedManually: team.AdmittedManually,
            formed: !!team.Formed, reopened: !team.Formed && !!team.FormedAt, hidden: team.Hidden, fields: team.ExtraFields, erasedFields: team.ErasedFields ?? [], standing: team.Standing,
        };
    });
}

// A team as the server's page or card gives it: its own lists of members and invitees stand for the people.
export function teamFromView(view: ManageTeam): Team {
    const member = (p: {UserID: string; Name: string; Email: string}, state: PersonState): Person => ({
        id: p.UserID, name: state === "invited" ? "" : p.Name || p.Email, email: p.Email, teamID: view.ID, teamName: view.Name, state,
        mail: "", invitedAt: null, answers: {}, stale: false, captain: state === "member" && p.UserID === view.CaptainID, fieldsMissing: 0, expired: false, awaitingPublication: false,
    });
    return {
        ...buildTeams([view], [])[0],
        members: (view.Members ?? []).map(p => member(p, "member")),
        pending: (view.PendingInvitations ?? []).map(p => member(p, "invited")),
    };
}

// How many people the team still needs to reach the minimum (0 = enough or no minimum).
export function missingPeople(team: Pick<Team, "seats" | "min">): number {
    return team.min === null ? 0 : Math.max(0, team.min - team.seats);
}

export function personHasAttention(person: Person, teams: Map<string, Team>): boolean {
    if (person.state === "invited" && (person.mail === "failed" || person.mail === "none" || person.stale)) return true;
    const team = person.teamID ? teams.get(person.teamID) : undefined;
    return !!team && missingPeople(team) > 0 && !team.admittedManually;
}

// Why a team is not admitted. The server admits a team when it is individual, admitted by hand, locked, or its size is
// within the event's limits (event_team_admitted): so the only reasons are too few people and too many.
export type AdmissionReason = {kind: "under" | "over"; count: number; limit: number};
export function admissionReasons(team: Team, max: number | null = null): AdmissionReason[] {
    if (team.admitted || team.admittedManually) return [];
    if (missingPeople(team) > 0) return [{kind: "under", count: team.seats, limit: team.min!}];
    return max !== null && team.seats > max ? [{kind: "over", count: team.seats, limit: max}] : [];
}

export const teamAdmission = (team: Team): "admitted" | "manual" | "not" => team.admittedManually ? "manual" : team.admitted ? "admitted" : "not";
