import {describe, expect, it} from "vitest";
import type {ManageParticipant} from "@/api/manageParticipants";
import type {ManageTeam} from "@/api/manageTeams";
import {admissionReasons, attention, buildPeople, buildTeams, matchPerson, matchTeam, missingPeople, sortAndFilter, teamAdmission} from "./peopleModel";

const now = Date.parse("2026-12-22T12:00:00Z");
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function participant(n: number, extra: Partial<ManageParticipant> = {}): ManageParticipant {
    return {
        UserID: uid(n), Name: `Person ${n}`, Email: `p${n}@example.test`, Pseudonym: "", DisplayName: "", TeamID: null, TeamName: "", Hidden: false, Invited: false,
        InvitedToTeam: false, InvitedTeamID: null, InvitedTeamName: "", InvitationSentAt: null, InvitationExpired: false, InvitationAwaitingPublication: false,
        Status: 2, CreatedAt: "2026-12-20T10:00:00Z", DecidedAt: null, Answers: {}, FieldsMissing: 0, InvitationMail: "", LastSeenAt: null, LastLabAt: null, ...extra,
    };
}
function team(n: number, extra: Partial<ManageTeam> = {}): ManageTeam {
    return {
        ID: uid(100 + n), Name: `Team ${n}`, CaptainID: uid(1), Hidden: false, MemberCount: 2, ExtraFields: {}, CreatedAt: "2026-12-20T10:00:00Z", FieldsMissing: 0,
        Members: [], PendingInvitations: [], Admitted: true, AdmittedManually: false, MinTeamSize: 2, CaptainPending: false, ...extra,
    };
}

describe("people of the event", () => {
    const t1 = team(1);
    const participants = [
        participant(1, {TeamID: t1.ID, TeamName: t1.Name}),
        participant(2, {TeamID: t1.ID, TeamName: t1.Name}),
        participant(3, {Status: 1, Invited: true, InvitedTeamID: t1.ID, InvitedTeamName: t1.Name, InvitationSentAt: "2026-12-21T09:00:00Z", InvitationMail: "failed", Name: "Hidden name"}),
        participant(4, {Status: 1, Invited: true, InvitationSentAt: "2026-12-20T09:00:00Z", InvitationMail: "accepted"}),
        participant(5, {Status: 1, Invited: true, InvitationSentAt: "2026-12-22T11:00:00Z", InvitationMail: "waiting"}),
        participant(6, {Status: 3}),
        participant(7),
    ];
    const people = buildPeople(participants, [t1], now);

    it("leaves out the rejected and does not show the profile name of an invitation", () => {
        expect(people.map(person => person.id)).not.toContain(uid(6));
        expect(people.find(person => person.id === uid(3))!.name).toBe("");
        expect(people.find(person => person.id === uid(3))!.state).toBe("invited");
        expect(people.find(person => person.id === uid(3))!.teamName).toBe("Team 1");
    });

    it("reads the state of the mail, and an old invitation is stale only when its mail did not fail", () => {
        const by = (n: number) => people.find(person => person.id === uid(n))!;
        expect(by(3)).toMatchObject({mail: "failed", stale: false});
        expect(by(4)).toMatchObject({mail: "accepted", stale: true});
        expect(by(5)).toMatchObject({mail: "waiting", stale: false});
        expect(by(1).mail).toBe("");
        expect(by(1).captain).toBe(true);
    });

    it("builds a team from its people, the invited ones apart", () => {
        const [built] = buildTeams([t1], people);
        expect(built.members.map(person => person.id)).toEqual([uid(1), uid(2)]);
        expect(built.pending.map(person => person.id)).toEqual([uid(3)]);
    });

    it("lists what needs attention: a failed letter, a stale invitation, a small team", () => {
        const small = team(2, {MemberCount: 1});
        const items = attention(people, buildTeams([t1, small], people));
        expect(items.map(item => item.kind).sort()).toEqual(["mailFailed", "stale", "teamSmall"]);
        expect(items.find(item => item.kind === "teamSmall")).toMatchObject({teamID: small.ID, need: 1});
        expect(attention(people, buildTeams([team(3, {MemberCount: 1, AdmittedManually: true})], people)).filter(item => item.kind === "teamSmall")).toHaveLength(0);
    });

    it("counts the missing people only when the team has a minimum", () => {
        expect(missingPeople({seats: 1, min: 3})).toBe(2);
        expect(missingPeople({seats: 4, min: 3})).toBe(0);
        expect(missingPeople({seats: 0, min: null})).toBe(0);
    });

    it("names the admission", () => {
        const [a, b, c] = buildTeams([team(1), team(2, {Admitted: false}), team(3, {Admitted: true, AdmittedManually: true})], people);
        expect([teamAdmission(a), teamAdmission(b), teamAdmission(c)]).toEqual(["admitted", "not", "manual"]);
    });

    it("finds a person by name, address or team, and a team by its people", () => {
        const [built] = buildTeams([t1], people);
        const by = (n: number) => people.find(person => person.id === uid(n))!;
        expect(matchPerson(by(2), "person 2")).toBe(true);
        expect(matchPerson(by(2), "P2@EXAMPLE")).toBe(true);
        expect(matchPerson(by(2), "team 1")).toBe(true);
        expect(matchPerson(by(7), "team 1")).toBe(false);
        expect(matchTeam(built, "p2@example")).toBe(true);
        expect(matchTeam(built, "nobody")).toBe(false);
        expect(matchPerson(by(7), "  ")).toBe(true);
    });

    it("lists by team, then by name, and filters", () => {
        const teams = buildTeams([t1, team(2, {Admitted: false, MemberCount: 1})], people);
        const sorted = sortAndFilter(people, teams, "all");
        expect(sorted.map(person => person.id)).toEqual([uid(3), uid(1), uid(2), uid(4), uid(5), uid(7)]);
        expect(sortAndFilter(people, teams, "noTeam").map(person => person.id)).toEqual([uid(4), uid(5), uid(7)]);
        expect(sortAndFilter(people, teams, "attention").map(person => person.id)).toEqual(expect.arrayContaining([uid(3), uid(4)]));
    });

    it("says why a team is not admitted from what the server returned", () => {
        const [short, captain, fields, none, ok] = buildTeams([
            team(1, {Admitted: false, MemberCount: 1}), team(2, {Admitted: false, CaptainPending: true}), team(3, {Admitted: false, FieldsMissing: 2}),
            team(4, {Admitted: false}), team(5),
        ], []);
        expect(admissionReasons(short)).toEqual([{kind: "size", count: 1}]);
        expect(admissionReasons(captain)).toEqual([{kind: "captain"}]);
        expect(admissionReasons(fields)).toEqual([{kind: "fields"}]);
        expect(admissionReasons(none)).toEqual([]);
        expect(admissionReasons(ok)).toEqual([]);
    });
});
