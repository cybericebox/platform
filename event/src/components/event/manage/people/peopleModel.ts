import {getLocale} from "@/utils/language";
import type {ManageParticipant} from "@/api/manageParticipants";
import type {ManageTeam} from "@/api/manageTeams";

// The page of people reads two lists (participants, teams) once and works on them in memory: what needs attention, who
// matches the search, which team lacks people. Pure functions, no network.

export type PersonState = "member" | "invited" | "application";
// unknown: a mail was queued once but its record is gone (the retention period), so nothing is known.
export type MailState = "" | "none" | "waiting" | "accepted" | "deferred" | "failed" | "unknown";

export type Person = {
    id: string; name: string; email: string; teamID: string | null; teamName: string; state: PersonState; mail: MailState;
    invitedAt: string | null; answers: Record<string, unknown>; erased?: readonly string[]; stale: boolean; captain: boolean; fieldsMissing: number; expired: boolean; awaitingPublication: boolean;
};

export type Team = {
    id: string; name: string; captainID: string; members: Person[]; pending: Person[]; seats: number; min: number | null;
    admitted: boolean; admittedManually: boolean;
    // The roster is closed (formed); hidden from the ranking; the answers of the team form.
    formed: boolean; hidden: boolean; fields: Record<string, unknown>; erasedFields?: readonly string[];
    // The jury suspended or excluded the team (empty: neither).
    standing: "" | "suspended" | "excluded";
};

export type AttentionKind = "mailFailed" | "mailNone" | "stale" | "teamSmall";
export type Attention = {key: string; kind: AttentionKind; personID?: string; teamID?: string; need?: number};

// An invitation that nobody answered for this long is worth a look.
export const staleAfterMs = 24 * 60 * 60 * 1000;

const mailStates: MailState[] = ["none", "waiting", "accepted", "deferred", "failed", "unknown"];

export function personName(p: Pick<ManageParticipant, "Name" | "DisplayName" | "Email">): string {
    return p.Name || p.DisplayName || p.Email;
}

export function buildPeople(participants: ManageParticipant[], teams: ManageTeam[], now = Date.now()): Person[] {
    const captains = new Set(teams.map(team => team.CaptainID));
    return participants.filter(p => p.Status !== 3).map(p => {
        const invitedPending = p.Invited && p.Status === 1;
        const state: PersonState = p.Status === 2 ? "member" : invitedPending ? "invited" : "application";
        const sent = p.InvitationSentAt ? Date.parse(p.InvitationSentAt) : NaN;
        const mail = invitedPending ? (mailStates.includes(p.InvitationMail as MailState) ? p.InvitationMail as MailState : p.InvitationSentAt ? "accepted" : "none") : "";
        return {
            id: p.UserID, name: invitedPending ? "" : personName(p), email: p.Email,
            teamID: invitedPending ? p.InvitedTeamID : p.TeamID, teamName: invitedPending ? p.InvitedTeamName : p.TeamName,
            state, mail, invitedAt: p.InvitationSentAt, answers: p.Answers, erased: p.ErasedAnswers ?? [], captain: state === "member" && captains.has(p.UserID) && p.TeamID !== null,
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
            formed: !!team.Formed, hidden: team.Hidden, fields: team.ExtraFields, erasedFields: team.ErasedFields ?? [], standing: team.Standing,
        };
    });
}

// How many people the team still needs to reach the minimum (0 = enough or no minimum).
export function missingPeople(team: Pick<Team, "seats" | "min">): number {
    return team.min === null ? 0 : Math.max(0, team.min - team.seats);
}

export function attention(people: Person[], teams: Team[]): Attention[] {
    const out: Attention[] = [];
    for (const person of people) {
        if (person.state !== "invited") continue;
        if (person.mail === "failed") out.push({key: `m${person.id}`, kind: "mailFailed", personID: person.id});
        else if (person.mail === "none") out.push({key: `n${person.id}`, kind: "mailNone", personID: person.id});
        else if (person.stale) out.push({key: `u${person.id}`, kind: "stale", personID: person.id});
    }
    for (const team of teams) {
        const need = missingPeople(team);
        if (need > 0 && !team.admittedManually) out.push({key: `s${team.id}`, kind: "teamSmall", teamID: team.id, need});
    }
    return out;
}

export function personHasAttention(person: Person, teams: Map<string, Team>): boolean {
    if (person.state === "invited" && (person.mail === "failed" || person.mail === "none" || person.stale)) return true;
    const team = person.teamID ? teams.get(person.teamID) : undefined;
    return !!team && missingPeople(team) > 0 && !team.admittedManually;
}

// Why a team is not admitted. The server admits a team when it is individual, admitted by hand, locked, or has at least the
// minimum of members (event_team_admitted): so the only reason a team is not admitted is too few people.
export type AdmissionReason = {kind: "size"; count: number};
export function admissionReasons(team: Team): AdmissionReason[] {
    if (team.admitted || team.admittedManually) return [];
    const need = missingPeople(team);
    return need > 0 ? [{kind: "size", count: need}] : [];
}

export const teamAdmission = (team: Team): "admitted" | "manual" | "not" => team.admittedManually ? "manual" : team.admitted ? "admitted" : "not";

const norm = (value: string) => value.toLowerCase().normalize("NFKC");

export function matchPerson(person: Person, query: string): boolean {
    const q = norm(query.trim());
    return !q || [person.name, person.email, person.teamName].some(value => norm(value).includes(q));
}

export function matchTeam(team: Team, query: string): boolean {
    const q = norm(query.trim());
    return !q || norm(team.name).includes(q) || [...team.members, ...team.pending].some(person => matchPerson(person, q));
}

export type PeopleFilter = "all" | "attention" | "noTeam" | "notAdmitted";

// The list goes by team, then by name; problems are not lifted (the block of attention and the filter are for them).
export function sortAndFilter(people: Person[], teams: Team[], filter: PeopleFilter): Person[] {
    const byTeam = new Map(teams.map(team => [team.id, team]));
    const keep = (person: Person) => filter === "all" ? true
        : filter === "attention" ? personHasAttention(person, byTeam)
            : filter === "noTeam" ? !person.teamID
                : !!person.teamID && byTeam.has(person.teamID) && teamAdmission(byTeam.get(person.teamID)!) === "not";
    const collator = new Intl.Collator(getLocale());
    const nameOf = (person: Person) => person.name || person.email;
    return people.filter(keep).sort((a, b) => {
        if (!a.teamName !== !b.teamName) return a.teamName ? -1 : 1;
        return collator.compare(a.teamName, b.teamName) || collator.compare(nameOf(a), nameOf(b));
    });
}
