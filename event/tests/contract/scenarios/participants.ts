import {describe, it, expect} from "vitest";
import {randomUUID} from "node:crypto";
import {as, raw, data, EVENT_ID as E} from "../lib/shim";
import {state, flagFor} from "../lib/state";
import {refused} from "../lib/expect";
import * as pc from "@/api/participantChallenges";
import * as pulse from "@/api/pulse";
import * as forms from "@/api/participantEventForms";
import * as fp from "@/api/participantFairplay";
import * as team from "@/api/eventTeams";
import * as auth from "@/api/clientAuth";
import * as inbox from "@/api/inbox";
import * as requirements from "@/api/manageRequirements";

export function participants() {
    describe("participants: the board and the forms", () => {
        for (const actor of ["p1", "p2", "p3"] as const) {
            it(actor + " sees who they are, their team and the pulse", async () => {
                as(actor);
                expect((await auth.getCurrentUser())?.ID).toBeTruthy();
                expect(await auth.getParticipation()).toBeTruthy();
                expect((await auth.getOwnTeam(E))?.Formed).toBe(true);
                await team.getOwnTeamMembers(E);
                await pulse.getPulse(E);
                await fp.getOwnReports(E);
            });
        }

        it("a form waits for each of them and holds back the answers until it is done", async () => {
            as("p1");
            const pending = await forms.getPendingEventForms(E);
            expect(pending.length).toBeGreaterThanOrEqual(1);
            const board = await pc.getOwnBoard(E);
            // A form that stops the answers does not hide the board.
            expect(board.Challenges.length).toBeGreaterThan(0);
            for (const challenge of board.Challenges) state.challenges[challenge.Snapshot.name] = {ID: challenge.ID, EventChallengeID: challenge.EventChallengeID, Hints: challenge.Hints};
            expect(Object.keys(state.challenges)).toContain("Caesar shift");
            await refused(pc.submitChallenge(E, state.challenges["Caesar shift"].EventChallengeID, flagFor("Caesar shift"), randomUUID()), 409);
        });

        it("the people fill the form and the organizer accepts it", async () => {
            for (const actor of ["p1", "p2", "p3"] as const) {
                as(actor);
                const [item] = await forms.getPendingEventForms(E);
                expect(item).toBeTruthy();
                const form = await forms.getOwnEventForm(E, state.form!.ID);
                await forms.submitEventForm(E, state.form!.ID, (form as {VersionID?: string; FormVersionID?: string}).VersionID ?? (form as {FormVersionID?: string}).FormVersionID ?? item.FormVersionID, {} as never);
            }
            as("org");
            const deliveries = (await requirements.getFormDeliveriesPage(E, state.form!.ID)).rows;
            for (const delivery of deliveries.filter(item => item.State === "submitted")) await requirements.acceptDelivery(E, state.form!.ID, delivery.UserID);
            as("p1");
            expect(await forms.getPendingEventForms(E)).toHaveLength(0);
        });
    });

    describe("participants: answers, hints, reports", () => {
        const answer = (name: string, value: string) => pc.submitChallenge(E, state.challenges[name].EventChallengeID, value, randomUUID());

        it("p1: a wrong answer, then the right one", async () => {
            as("p1");
            expect((await answer("Caesar shift", "ICE{nope}")).Correct).toBe(false);
            const right = await answer("Caesar shift", flagFor("Caesar shift"));
            expect(right.Correct).toBe(true);
        });

        it("p1: a hint, then a solve, and the list of solves", async () => {
            as("p1");
            const hint = await pc.unlockChallengeHint(E, state.challenges["Base64 layers"].EventChallengeID, state.challenges["Base64 layers"].Hints[0].ID, state.challenges["Base64 layers"].Hints[0].Cost);
            expect(hint.Unlocked).toBe(true);
            expect(hint.Content).toBeTruthy();
            expect((await answer("Base64 layers", flagFor("Base64 layers"))).Correct).toBe(true);
            const solves = await pc.getChallengeSolves(E, state.challenges["Caesar shift"].EventChallengeID);
            expect(solves.Total).toBeGreaterThanOrEqual(1);
        });

        it("p2 and p3 answer too", async () => {
            as("p2");
            for (let i = 0; i < 3; i++) await answer("Hidden metadata", "ICE{wrong" + i + "}");
            expect((await answer("Caesar shift", flagFor("Caesar shift"))).Correct).toBe(true);
            expect((await answer("Hidden metadata", flagFor("Hidden metadata"))).Correct).toBe(true);
            as("p3");
            expect((await answer("Caesar shift", "ICE{seed_caesar}")).Correct).toBe(false);
            expect((await answer("Deleted file", flagFor("Caesar shift"))).Correct).toBe(false);
        });

        it("the board shows what was solved", async () => {
            as("p1");
            const board = await pc.getOwnBoard(E);
            const solved = board.Challenges.filter(item => item.SolvedAt).map(item => item.Snapshot.name).sort();
            expect(solved).toEqual(["Base64 layers", "Caesar shift"]);
        });

        it("p1 reports a problem, and an appeal needs a decision first", async () => {
            as("p1");
            const report = await fp.sendReport(E, {Kind: "problem", ChallengeID: state.challenges["Hidden metadata"].EventChallengeID, Body: "The photo does not open"});
            expect(report.Status).toBe("open");
            await refused(fp.sendReport(E, {Kind: "appeal", Body: "We ask to check it"}), 409, 4010);
            expect((await fp.getOwnReports(E)).length).toBe(1);
        });

        it("p2 sends a second report, to open a case from", async () => {
            as("p2");
            await fp.sendReport(E, {Kind: "problem", ChallengeID: state.challenges["Caesar shift"].EventChallengeID, Body: "Second report about Caesar"});
        });

        it("a report about a question the team does not have is refused", async () => {
            as("p1");
            await refused(fp.sendReport(E, {Kind: "problem", ChallengeID: randomUUID(), Body: "x"}), 400, 4008);
            expect(data(await raw("GET", "/api/events/" + E + "/teams/challenges/mine"), "board")).toBeTruthy();
            expect(inbox.getInboxSince).toBeTruthy();
        });
    });
}
