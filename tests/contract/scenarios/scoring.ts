import {describe, it, expect} from "vitest";
import {randomUUID} from "node:crypto";
import {as, raw, data, EVENT_ID as E} from "../lib/shim";
import {state} from "../lib/state";
import * as manage from "@/api/manage";
import * as challenges from "@/api/manageChallenges";
import * as stages from "@/api/manageStages";
import * as corrections from "@/api/manageCorrections";
import * as analytics from "@/api/manageAnalyticsTasks";
import * as results from "@/api/manageResults";

type Table = manage.PointsTable;
const raised = (table: Table, by: number): Table => Object.fromEntries(manage.POINTS_LEVELS.map(level => [level, table[level] + by])) as Table;

async function putTable(table: Table) {
    const saved: manage.ManageScoringInput & {UpdatedAt?: string} = {...await manage.getManageScoring(E)};
    delete saved.UpdatedAt;
    return manage.putManageScoring(E, {...saved, PointsByDifficulty: table});
}

async function firstTasks() {
    const [attachment] = await challenges.getEventExerciseAttachments(E);
    const tasks = () => challenges.getEventBoardChallenges(E, attachment.ID);
    return {attachment, tasks};
}

// The choice task of the module added before the start, for the attempts after it.
let challengeID = "", wrong = "", right = "";

// Called inside the organizer's steps before the start.
export function pointsBeforeStart() {
    it("a new table moves the points of the tasks and leaves the one set by hand, which the table can take back", async () => {
        as("org");
        const {attachment, tasks} = await firstTasks();
        const table = (await manage.getManageScoring(E)).PointsByDifficulty;
        const [first] = await tasks();
        const level = first.Snapshot.difficulty as keyof Table;
        const same = {Points: first.Points, HintsEnabled: first.HintsEnabled, MaxFlagAttempts: first.MaxFlagAttempts};
        // A save that does not change the value does not mark it as set by hand.
        expect((await challenges.updateEventBoardChallenge(E, attachment.ID, first.ID, same)).PointsManual).toBe(first.PointsManual);
        expect((await challenges.updateEventBoardChallenge(E, attachment.ID, first.ID, {...same, Points: 77})).PointsManual).toBe(true);
        await putTable(raised(table, 1));
        const after = await tasks();
        expect(after.find(task => task.ID === first.ID)).toMatchObject({Points: 77, PointsManual: true});
        const back = await challenges.updateEventBoardChallenge(E, attachment.ID, first.ID, {...same, PointsFromTable: true});
        expect(back).toMatchObject({Points: table[level] + 1, PointsManual: false});
        await putTable(table);
        expect((await tasks()).find(task => task.ID === first.ID)!.Points).toBe(table[level]);
    });

    it("a module with a choice task is added to the second part", async () => {
        as("org");
        const created = data(await raw("POST", "/api/exercises", {Name: "Contract choice", Description: "One right option", Tags: []}), "create the module");
        data(await raw("PUT", "/api/exercises/" + created.ID + "/draft", {Revision: "", AdminNote: "", Variants: [{Index: 0, Note: "", Tasks: [
            {Name: "Pick one", Difficulty: "easy", Description: {root: {type: "root", version: 1, children: [{type: "paragraph", version: 1, children: [{type: "text", version: 1, text: "Pick the right one"}]}]}}, Check: {Answer: {Type: "one", Options: [{Text: "right", Correct: true}, {Text: "wrong"}]}}},
        ]}]}), "save the draft");
        data(await raw("POST", "/api/exercises/" + created.ID + "/publish"), "publish");
        const choice = (await challenges.getPublishedExerciseChoices(E, {search: "Contract choice"}))[0];
        expect(choice).toMatchObject({Suitability: "mixed", WithoutFlag: 1});
        const attached = await challenges.attachEventExercise(E, choice.PublishedVersionID, 0, null);
        await stages.setExerciseStage(E, attached.ID, state.partTwo!);
        await challenges.setModulesShowing(E, [attached.ID], {OpenMode: 0, OpenAt: null, OpenAfterSeconds: null, CloseAt: null, CloseAfterSeconds: null});
        const [task] = await challenges.getEventBoardChallenges(E, attached.ID);
        expect(task.Snapshot.answer?.type).toBe("one");
        challengeID = task.ID;
        const full = data(await raw("GET", "/api/events/" + E + "/manage/exercises/" + attached.ID + "/challenges"), "read the options");
        const options = full[0].Snapshot.answer.options as {id: string; text: string}[];
        wrong = options.find(option => option.text === "wrong")!.id;
        right = options.find(option => option.text === "right")!.id;
    });

}

export function scoringAndChoices() {
    describe("attempts of a choice task", () => {
                const pick = async (option: string) => {
            const response = await fetch("https://api.example.test/api/events/" + E + "/teams/challenges/" + challengeID + "/submit", {
                method: "POST", headers: {Accept: "application/json", "Content-Type": "application/json", "Idempotency-Key": randomUUID()}, body: JSON.stringify({Options: [option]}),
            });
            const json = await response.json();
            return {status: response.status, code: json.Status?.Code as number | undefined, correct: json.Data?.Correct as boolean | undefined};
        };

        it("one attempt by default, and a second one when the organizer allows two", async () => {
            as("org");
            expect((await manage.getManageConfig(E)).MaxChoiceAttempts).toBe(1);
            as("p1");
            expect(await pick(wrong)).toMatchObject({status: 200, correct: false});
            expect((await pick(right)).status).toBe(409);
            as("org");
            const config = await manage.getManageConfig(E);
            expect((await manage.putManageConfig(E, manage.manageConfigInput({...config, MaxChoiceAttempts: 2}))).MaxChoiceAttempts).toBe(2);
            as("p1");
            expect(await pick(right)).toMatchObject({status: 200, correct: true});
        });
    });
    describe("recomputed after the start", () => {
        it("a new table moves the points of the tasks and of the results", async () => {
            as("org");
            const table = (await manage.getManageScoring(E)).PointsByDifficulty;
            const [attachment] = (await challenges.getEventExerciseAttachments(E)).filter(item => item.ExerciseName === "Contract choice");
            const task = async () => (await challenges.getEventBoardChallenges(E, attachment.ID))[0];
            const points = async () => (await results.getModeratorResults(E)).Teams.flatMap(team => team.Solves).find(solve => solve.ChallengeID === challengeID)!.Points;
            const level = (await task()).Snapshot.difficulty as keyof Table;
            await putTable(raised(table, 5));
            expect((await task()).Points).toBe(table[level] + 5);
            expect(await points()).toBe(table[level] + 5);
            await putTable(table);
            expect(await points()).toBe(table[level]);
        });

        it("partial points are turned on and off", async () => {
            as("org");
            const config = await manage.getManageConfig(E);
            expect(config.PartialPoints).toBe(false);
            const on = await manage.putManageConfig(E, manage.manageConfigInput({...config, PartialPoints: true}));
            expect(on.PartialPoints).toBe(true);
            expect((await manage.putManageConfig(E, manage.manageConfigInput({...on, PartialPoints: false}))).PartialPoints).toBe(false);
        });

        it("the analytics of a choice task counts the teams of each option", async () => {
            as("org");
            const choices = await analytics.getAnalyticsChoices(E, challengeID);
            expect(choices.Type).toBe("one");
            expect(choices.Variants[0].Options.find(option => option.ID === right)).toMatchObject({Correct: true, Teams: 1});
        });

        it("another answer of a choice task is read, previewed and accepted", async () => {
            as("org");
            const choices = await corrections.listQuestionChoices(E, challengeID);
            expect(choices.Type).toBe("one");
            const [variant] = choices.Variants;
            expect(variant.Key.Options).toEqual([right]);
            const request = {ChallengeID: challengeID, Kind: "answer" as const, Choice: {Options: [wrong]}, VariantIndex: variant.VariantIndex};
            const preview = await corrections.previewCorrection(E, request);
            await corrections.applyCorrection(E, {...request, Reason: "both are right", Fingerprint: preview.Fingerprint});
            expect((await corrections.listCorrections(E, challengeID))[0]).toMatchObject({Kind: "answer", Choice: {Options: [wrong]}, VariantIndex: variant.VariantIndex});
            expect((await corrections.listQuestionChoices(E, challengeID)).Variants[0].Accepted).toEqual([{Options: [wrong], Matches: []}]);
        });
    });
}
