import {describe, it, expect} from "vitest";
import {as, raw, data, users, until, EVENT_ID as E} from "../lib/shim";
import {state} from "../lib/state";
import * as manage from "@/api/manage";
import * as stages from "@/api/manageStages";
import * as challenges from "@/api/manageChallenges";
import * as forms from "@/api/manageFormResponses";
import * as requirements from "@/api/manageRequirements";
import * as results from "@/api/manageResults";
import * as live from "@/api/manageLive";
import * as people from "@/api/manageParticipants";
import * as manageTeams from "@/api/manageTeams";
import * as teams from "@/api/eventTeams";
import * as pform from "@/api/manageParticipantForm";
import {pointsBeforeStart} from "./scoring";

// The organizer builds the event through the API; the people come after the form and its rule exist.
export function setup() {
    describe("setup: the organizer", () => {
        it("reads the settings of the event", async () => {
            as("org");
            await manage.getManageAccess(E); await manage.getManageName(E); await manage.getManageConfig(E); await manage.getManageLifecycle(E);
            await manage.getManageScoring(E); await manage.getManageContent(E); await manage.getManagePages(E);
            await stages.getManageStages(E); await manageTeams.getManageTeams(E, null); await people.getManageParticipants(E, {kind: "participants"}, null);
            await results.getResultsSettings(E); await results.getModeratorResults(E); await live.getManageLive(E); await live.getLiveScreens(E);
            await challenges.getEventExerciseAttachments(E); await challenges.getHintUnlocksPage(E, {pageSize: 50, sortBy: "time", sortDir: "desc"});
            await forms.getManageGenericForms(E); await pform.getManageParticipantForm(E);
        });

        it("makes the jury event staff", async () => {
            as("org");
            data(await raw("PUT", "/api/events/" + E + "/managers/" + users.jury.id, {Role: 2}), "set the jury");
            const list = data(await raw("GET", "/api/events/" + E + "/managers"), "list the managers") as {UserID: string}[];
            expect(list.map(item => item.UserID)).toContain(users.jury.id);
        });

        it("sets the start a little ahead, so that the people can still register", async () => {
            as("org");
            state.start = new Date(Date.now() + 75_000);
            state.finish = new Date(Date.now() + 150 * 60_000);
        });

        it("makes two parts: one by the clock, one by the button, two big tasks each", async () => {
            as("org");
            const start = state.start!, finish = state.finish!;
            const lifecycle = await manage.getManageLifecycle(E);
            const {Version} = await stages.getManageSchedule(E);
            const saved = await stages.putManageSchedule(E, {Version, JoinPolicy: lifecycle.JoinPolicy, PublishAt: lifecycle.PublishAt, WithdrawAt: lifecycle.WithdrawAt, Parts: [
                {ID: null, Name: "Part one", OpensAt: start.toISOString(), ClosesAt: new Date(start.getTime() + 60 * 60_000).toISOString(), StartMode: 0},
                {ID: null, Name: "Part two", OpensAt: new Date(start.getTime() + 70 * 60_000).toISOString(), ClosesAt: finish.toISOString(), StartMode: 1},
            ]});
            expect(saved.Lifecycle.StartAt).toBeTruthy();
            const [one, two] = saved.Parts;
            state.partOne = one.ID; state.partTwo = two.ID;
            const attachments = await challenges.getEventExerciseAttachments(E);
            expect(attachments.length).toBeGreaterThanOrEqual(4);
            await stages.setExerciseStage(E, attachments[0].ID, one.ID); await stages.setExerciseStage(E, attachments[1].ID, one.ID);
            await stages.setExerciseStage(E, attachments[2].ID, two.ID); await stages.setExerciseStage(E, attachments[3].ID, two.ID);
            await stages.updateManageStage(E, two.ID, {RatingWeight: 2});
            expect((await stages.getManageStages(E)).map(stage => stage.Name)).toEqual(["Part one", "Part two"]);
        });

        it("makes a form with a rule for every approved participant", async () => {
            as("org");
            const form = await forms.createManageGenericForm(E, {Title: "Rules of the event", Enabled: true, Required: true, Document: {root: {children: [{type: "paragraph", version: 1, children: [{type: "text", text: "I follow the rules", version: 1}]}], type: "root", version: 1}} as never});
            state.form = form;
            await requirements.createFormRule(E, form.ID, {Rule: {Trigger: "registration_open_completed", Audience: {kind: "all_participants"}, Presentation: "modal", Dismissible: false, Gates: ["challenge.submit"], Review: "organiser", AfterDeadline: "mark", Subject: "person"}, IncludeFuture: true, Enabled: true, BlocksEnabled: false});
            const rules = await requirements.getFormAssignments(E, form.ID);
            expect(rules).toHaveLength(1);
            state.ruleID = rules[0].ID;
        });
    });

    describe("setup: the people", () => {
        for (const [actor, name] of [["p1", "Contract Alpha"], ["p2", "Contract Beta"], ["p3", "Contract Gamma"]] as const) {
            it(actor + " registers and makes a team", async () => {
                as(actor);
                data(await raw("POST", "/api/events/self/join"), actor + " joins");
                await teams.createEventTeam(E, name);
            });
        }

        it("the organizer admits and forms the teams (one person each)", async () => {
            as("org");
            const page = await manageTeams.getManageTeams(E, null);
            const own = (page.Items ?? []).filter(team => /^Contract /.test(team.Name));
            expect(own).toHaveLength(3);
            for (const team of own) await manageTeams.setManageTeamAdmission(E, team.ID, true);
            const open = ((await manageTeams.getManageTeams(E, null, {}, 100)).Items ?? []).filter(team => !team.Formed && !team.FormedAt);
            await manageTeams.formManageTeams(E, {Teams: open.length, Outside: open.filter(team => !team.Admitted).map(team => team.ID), AdmitOutside: true});
        });

        it("the form of the rule is delivered to each of them after approval", async () => {
            as("org");
            // The delivery follows the signal of the registration: the server makes it a moment later.
            await until("the deliveries of the form", async () => (await requirements.getFormDeliveriesPage(E, state.form!.ID)).rows.length >= 3, 60_000);
        });

        it("the organizer turns the form into a stop for answers", async () => {
            as("org");
            const impact = await requirements.getAssignmentImpact(E, state.form!.ID, state.ruleID!);
            expect(impact.People).toBeGreaterThanOrEqual(3);
            await requirements.setAssignmentBlocks(E, state.form!.ID, state.ruleID!, true, impact.People);
            expect((await requirements.getFormAssignments(E, state.form!.ID))[0].BlocksEnabled).toBe(true);
        });

        pointsBeforeStart();

        it("the event starts", async () => {
            as("org");
            await until("the start of the event", async () => (await manage.getManageLifecycle(E)).Status === "started", 120_000);
        });
    });
}
