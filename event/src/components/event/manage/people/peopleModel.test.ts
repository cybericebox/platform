import {describe, expect, it} from "vitest";
import type {ManageParticipant} from "@/api/manageParticipants";
import type {ManageTeam} from "@/api/manageTeams";
import {admissionReasons, buildPeople, buildTeams, missingPeople, personHasAttention, teamAdmission} from "./peopleModel";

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
        Members: [], PendingInvitations: [], Admitted: true, AdmittedManually: false, MinTeamSize: 2, CaptainPending: false, Standing: "", ...extra,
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

    it("marks the people who need a look: a failed letter, a stale invitation, a member of a short team", () => {
        const small = team(2, {MemberCount: 1});
        const extra = buildPeople([...participants, participant(8, {TeamID: small.ID, TeamName: small.Name})], [t1, small], now);
        const teams = new Map(buildTeams([t1, small], extra).map(item => [item.id, item]));
        expect(extra.filter(person => personHasAttention(person, teams)).map(person => person.id)).toEqual([uid(3), uid(4), uid(8)]);
    });

    it("counts the missing people only when the team has a minimum", () => {
        expect(missingPeople({seats: 1, min: 3})).toBe(2);
        expect(missingPeople({seats: 4, min: 3})).toBe(0);
        expect(missingPeople({seats: 0, min: null})).toBe(0);
    });

    it("tells a team open again apart: it was confirmed before and no longer is", () => {
        const [reopened, fresh, formed] = buildTeams([team(1, {Formed: false, FormedAt: "2026-12-20T10:00:00Z"}), team(2, {Formed: false}), team(3, {Formed: true, FormedAt: "2026-12-20T10:00:00Z"})], []);
        expect([reopened.reopened, fresh.reopened, formed.reopened]).toEqual([true, false, false]);
    });

    it("names the admission", () => {
        const [a, b, c] = buildTeams([team(1), team(2, {Admitted: false}), team(3, {Admitted: true, AdmittedManually: true})], people);
        expect([teamAdmission(a), teamAdmission(b), teamAdmission(c)]).toEqual(["admitted", "not", "manual"]);
    });

    it("gives the one reason the server has for a team that is not admitted: too few people", () => {
        const [short, none, ok, manual] = buildTeams([team(1, {Admitted: false, MemberCount: 1}), team(2, {Admitted: false}), team(3), team(4, {Admitted: false, MemberCount: 1, AdmittedManually: true})], []);
        expect(admissionReasons(short)).toEqual([{kind: "under", count: short.seats, limit: short.min}]);
        expect(admissionReasons({...ok, admitted: false, seats: 5}, 4)).toEqual([{kind: "over", count: 5, limit: 4}]);
        expect(admissionReasons(none)).toEqual([]);
        expect(admissionReasons(ok)).toEqual([]);
        expect(admissionReasons(manual)).toEqual([]);
    });
});
