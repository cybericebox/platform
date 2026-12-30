import {describe, it, expect} from "vitest";
import {randomUUID} from "node:crypto";
import {as, raw, data, until, EVENT_ID as E} from "../lib/shim";
import {state, flagFor} from "../lib/state";
import {refused} from "../lib/expect";
import * as journal from "@/api/manageJournal";
import * as attempts from "@/api/manageAttempts";
import * as fair from "@/api/manageFairplay";
import * as corrections from "@/api/manageCorrections";
import * as results from "@/api/manageResults";
import * as live from "@/api/manageLive";
import * as run from "@/api/manageRun";
import * as preview from "@/api/participantPreview";
import * as pc from "@/api/participantChallenges";
import * as inbox from "@/api/inbox";
import * as challenges from "@/api/manageChallenges";
import * as analytics from "@/api/manageAnalyticsReport";

export function organizer() {
    describe("organizer: what the people did", () => {
        it("reads the answers, and the journal", async () => {
            as("org");
            const page = await attempts.getManageAttempts(E, attempts.emptyAttemptFilters, null);
            expect(page.Total).toBeGreaterThanOrEqual(8);
            const entries = await journal.getEventJournal(E, journal.emptyJournalFilters, null);
            const actions = entries.Items.map(item => item.Action);
            for (const expected of ["stage.created", "forms.assigned", "team.formed", "staff.set"]) expect(actions).toContain(expected);
        });

        it("answers a report, opens a case from the other one and decides it", async () => {
            as("org");
            const reports = (await fair.getReportsPage(E, {page: 1, pageSize: 100})).Items;
            const open = reports.filter(report => report.Status === "open");
            expect(open.length).toBeGreaterThanOrEqual(2);
            // The report of a team without machines says so in words.
            expect(open[0].Context.machines?.actual).toBe("none");
            await fair.answerReport(E, open[0].ID, "Fixed, thank you");
            const made = await fair.openCaseFromReport(E, open[1].ID);
            expect((await fair.getCase(E, made.ID)).ID).toBe(made.ID);
            await fair.decideCase(E, made.ID, {Outcome: 1, Reason: "Checked, nothing wrong"} as never);
            expect((await fair.getCasesPage(E, {page: 1, pageSize: 100, status: ["decided"]})).Items.map(item => item.ID)).toContain(made.ID);
            expect((await fair.getReportsPage(E, {page: 1, pageSize: 100, status: ["answered"]})).Total).toBeGreaterThanOrEqual(1);
        });

        it("the results carry the rating of the parts that have begun", async () => {
            as("org");
            const snapshot = await results.getManageResults(E, "page");
            expect(snapshot.Scoreboard.length).toBeGreaterThanOrEqual(3);
            expect(snapshot.Rating?.Scopes.length).toBeGreaterThanOrEqual(1);
            expect(snapshot.Rating?.Entries[0].Place).toBe(1);
            await results.getManageResults(E, "live");
        });

        it("the run, the pulse and the preview board answer", async () => {
            as("org");
            const state0 = await run.getRunState(E);
            expect(state0.Parts.length).toBe(2);
            await run.getRunPulse(E);
            await preview.getPreviewBoard(E);
            await challenges.getEventExerciseAttachments(E);
            await analytics.getAnalyticsReport(E);
        });

        it("makes a screen, publishes it, and the link shows it without a session", async () => {
            as("org");
            const screen = await live.createLiveScreen(E, {Name: "Projector"});
            const editor = await live.getLiveScreenEditor(E, screen.ID);
            await live.saveLiveScreenDraft(E, screen.ID, editor.Published);
            await live.publishLiveScreen(E, screen.ID);
            const link = await live.issueLiveScreenLink(E, screen.ID, "day" as never);
            expect(link.Token).toBeTruthy();
            as("anon");
            expect((await live.getLiveScreenByLink(link.Token!)).Screen?.ID).toBe(screen.ID);
            expect((await live.getLiveScreenResultsByLink(link.Token!)).Scoreboard.length).toBeGreaterThanOrEqual(3);
            as("org");
            await live.revokeLiveScreenLink(E, screen.ID);
        });
    });

    describe("organizer: what participants see of the results", () => {
        const path = "/api/events/" + E + "/manage/results-settings";
        it("the four choices are read and saved, each apart from the rest, and a participant is cut to them", async () => {
            as("org");
            const before = data(await raw("GET", path), "read the settings");
            expect(before).toMatchObject({SolvesVisibility: "names", ShowOwnPoints: true, ResultsDetail: "full", TeamDetail: "normal"});
            // The fields the server requires, and only the choice: what is left out keeps its value.
            const required = {ScoreboardVisibility: before.ScoreboardVisibility, FreezeEnabled: before.FreezeEnabled, FreezeMinutes: before.FreezeMinutes, ChartEnabled: before.ChartEnabled, ChartTeams: before.ChartTeams, RowsLimit: before.RowsLimit};
            const saved = data(await raw("PUT", path, {...required, SolvesVisibility: "count", TeamDetail: "minimal"}), "save two choices");
            expect(saved).toMatchObject({SolvesVisibility: "count", TeamDetail: "minimal", ShowOwnPoints: true, ResultsDetail: "full"});
            // A participant gets the cut at once: no last answer for the team, and no names of the solvers.
            as("p1");
            const board = await pc.getOwnBoard(E);
            expect(board.Challenges.every(item => item.LastAnswer === null)).toBe(true);
            as("org");
            data(await raw("PUT", path, {...required, SolvesVisibility: "names", TeamDetail: "normal"}), "put the choices back");
            expect(data(await raw("GET", path), "read again")).toMatchObject({SolvesVisibility: "names", TeamDetail: "normal"});
        });
    });

    describe("organizer: corrections and the message to the teams", () => {
        const HIDDEN = () => state.challenges["Hidden metadata"].EventChallengeID;
        const unread = async () => { as("p2"); return (await inbox.getInboxSince(E, "")).Unread; };

        it("accepts one more answer: the teams are told by default", async () => {
            const before = await unread();
            as("org");
            const preview = await corrections.previewCorrection(E, {ChallengeID: HIDDEN(), Kind: "answer", Answer: "ICE{wrong1}"});
            expect(preview.AttemptsJudged).toBe(1);
            // The team whose place only moves is not one of those told: the teams whose own result changes are.
            const applied = await corrections.applyCorrection(E, {ChallengeID: HIDDEN(), Kind: "answer", Answer: "ICE{wrong1}", Reason: "The author wrote the flag in two ways", Fingerprint: preview.Fingerprint});
            state.corrected = applied.ID;
            expect((await corrections.listCorrections(E, HIDDEN()))[0]?.Standing).toBe(true);
            await until("the message of the correction", async () => (await unread()) > before);
        });

        it("undoes it with the message switched off: nobody is told", async () => {
            as("org");
            const preview = await corrections.previewCorrection(E, {ChallengeID: HIDDEN(), Kind: "undo", CorrectionID: state.corrected});
            // Messages of earlier steps still arrive one by one: count once they have stopped.
            let before = await unread();
            await until("the inbox to stand", async () => { await new Promise(resolve => setTimeout(resolve, 1500)); const now = await unread(); const still = now === before; before = now; return still; }, 30_000);
            as("org");
            await corrections.applyCorrection(E, {ChallengeID: HIDDEN(), Kind: "undo", CorrectionID: state.corrected, Reason: "Wrong decision", Fingerprint: preview.Fingerprint, Notify: false});
            await new Promise(resolve => setTimeout(resolve, 1500));
            expect(await unread()).toBe(before);
        });

        it("withdraws the question: the board says so, answers are refused; then takes it back", async () => {
            as("org");
            const preview = await corrections.previewCorrection(E, {ChallengeID: HIDDEN(), Kind: "withdraw", Mode: "keep"});
            const applied = await corrections.applyCorrection(E, {ChallengeID: HIDDEN(), Kind: "withdraw", Mode: "keep", Reason: "The question is broken", Fingerprint: preview.Fingerprint});
            state.withdrawalID = applied.ID;
            as("p1");
            const board = await pc.getOwnBoard(E);
            expect(board.Challenges.find(item => item.EventChallengeID === HIDDEN())?.Withdrawn).toBe(true);
            await refused(pc.submitChallenge(E, HIDDEN(), flagFor("Hidden metadata"), randomUUID()), 409, 1966);
            as("org");
            const undo = await corrections.previewCorrection(E, {ChallengeID: HIDDEN(), Kind: "undo", CorrectionID: state.withdrawalID});
            await corrections.applyCorrection(E, {ChallengeID: HIDDEN(), Kind: "undo", CorrectionID: state.withdrawalID, Reason: "It works again", Fingerprint: undo.Fingerprint});
            as("p1");
            expect((await pc.getOwnBoard(E)).Challenges.find(item => item.EventChallengeID === HIDDEN())?.Withdrawn).toBe(false);
        });

        it("the journal wrote all of it", async () => {
            as("org");
            const actions = (await journal.getEventJournal(E, journal.emptyJournalFilters, null)).Items.map(item => item.Action);
            for (const expected of ["question.answer_added", "question.correction_undone", "question.withdrawn", "reports.answered", "cases.opened", "cases.decided"]) expect(actions).toContain(expected);
        });
    });
}
