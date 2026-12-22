import {describe, it, expect} from "vitest";
import {randomUUID} from "node:crypto";
import {as, sql, until, EVENT_ID as E} from "../lib/shim";
import {state} from "../lib/state";
import * as pc from "@/api/participantChallenges";
import * as attempts from "@/api/manageAttempts";
import * as stages from "@/api/manageStages";
import * as run from "@/api/manageRun";

// The kinds of answer the backend has: a flag, a text compared with a value, a text a person reviews.
const TEXT = "Find the landmark";
const REVIEWED = "Puzzle one";

export function texts() {
    describe("answers that are texts", () => {
        it("two questions of the second part become a text and a reviewed text", () => {
            // The seed has flags only; the questions are changed in the pinned exercise version, where the teams' copies are made from
            // (the second part has not begun, so no team has them yet), and in the snapshot of the event.
            const literal = (value: unknown) => "'" + (typeof value === "string" ? value : JSON.stringify(value)).replaceAll("'", "''") + "'";
            // The text of a jsonb value, as the database writes it.
            const jsonb = (value: unknown) => JSON.stringify(value).replaceAll('":', '": ').replaceAll(',"', ', "');
            const edit = (flag: string, check: object) => sql("set local cybericebox.catalog_metadata_writer = '1'; update exercise_versions set variants = replace(variants::text, "
                + literal(jsonb({answer: {type: "flag", values: [flag]}})) + ", " + literal(jsonb(check)) + ")::jsonb");
            edit("ICE{seed_find_landmark}", {answer: {type: "text", values: ["Eiffel Tower"], ignore_case: true, input_hint: "Name of the building"}});
            edit("ICE{seed_puzzle_one}", {reviewed: {input_hint: "Describe the steps"}});
            const answer = (name: string, options: object) => sql("update event_challenges set snapshot = jsonb_set(snapshot, '{answer}', " + literal(options) + "::jsonb) where snapshot->>'name' = " + literal(name));
            answer(TEXT, {type: "text", input_hint: "Name of the building", ignore_case: true});
            answer(REVIEWED, {type: "text", input_hint: "Describe the steps", reviewed: true});
            state.textName = TEXT; state.reviewedName = REVIEWED;
        });

        it("the second part begins by its button, with a countdown first", async () => {
            as("org");
            await stages.updateManageStage(E, state.partOne!, {CloseNow: true});
            await run.pressRun(E, {PartID: state.partTwo!});
            as("p1");
            const board = await pc.getOwnBoard(E);
            // Between the press and T0 the board carries the moment only: no task is named.
            expect(board.Countdown?.StartsAt).toBeTruthy();
            await until("the part to open", async () => {
                const next = await pc.getOwnBoard(E);
                return next.Challenges.some(item => item.Snapshot.name === TEXT);
            }, 60_000, 1000);
        });

        it("a text question tells the page what field it needs", async () => {
            as("p1");
            const board = await pc.getOwnBoard(E);
            const text = board.Challenges.find(item => item.Snapshot.name === TEXT)!;
            const reviewed = board.Challenges.find(item => item.Snapshot.name === REVIEWED)!;
            expect(text.Snapshot.answer).toMatchObject({type: "text", input_hint: "Name of the building", reviewed: false});
            expect(reviewed.Snapshot.answer).toMatchObject({type: "text", input_hint: "Describe the steps", reviewed: true});
            state.challenges[TEXT] = {ID: text.ID, EventChallengeID: text.EventChallengeID, Hints: text.Hints};
            state.challenges[REVIEWED] = {ID: reviewed.ID, EventChallengeID: reviewed.EventChallengeID, Hints: reviewed.Hints};
            // The limit is the server's: absent until the server says it, a positive number after.
            expect(text.AnswerMaxBytes === null || text.AnswerMaxBytes > 0).toBe(true);
        });

        it("a text compared with a value is checked at once, ignoring case", async () => {
            as("p1");
            const wrong = await pc.submitChallenge(E, state.challenges[TEXT].EventChallengeID, "Big Ben", randomUUID());
            expect(wrong).toMatchObject({Correct: false, Pending: false});
            const right = await pc.submitChallenge(E, state.challenges[TEXT].EventChallengeID, "eiffel tower", randomUUID());
            expect(right.Correct).toBe(true);
        });

        it("an answer a person reviews waits, comes back with the words of the checker, and is accepted", async () => {
            as("p1");
            const id = state.challenges[REVIEWED].EventChallengeID;
            const text = "First I looked at the board.\nThen I tried the second row.";
            const sent = await pc.submitChallenge(E, id, text, randomUUID());
            expect(sent).toMatchObject({Correct: false, Pending: true});
            let mine = (await pc.getOwnBoard(E)).Challenges.find(item => item.EventChallengeID === id)!;
            expect(mine.ReviewPending).toBe(true);
            expect(mine.LastAnswer?.Answer).toBe(text);

            as("org");
            const queue = await attempts.getReviewQueue(E);
            const item = queue.Items.find(entry => entry.ChallengeName === REVIEWED)!;
            expect(item).toBeTruthy();
            expect(item.Answer).toBe(text);
            await attempts.decideManageAttempt(E, item.ID, "rejected", "Add the steps", item.DecisionID);

            as("p1");
            mine = (await pc.getOwnBoard(E)).Challenges.find(entry => entry.EventChallengeID === id)!;
            expect(mine.ReviewReturnReason).toBe("Add the steps");
            expect(mine.ReviewPending).toBe(false);

            const again = await pc.submitChallenge(E, id, text + "\nThird step.", randomUUID());
            expect(again.Pending).toBe(true);
            as("org");
            const second = (await attempts.getReviewQueue(E)).Items.find(entry => entry.ChallengeName === REVIEWED)!;
            await attempts.decideManageAttempt(E, second.ID, "accepted", "Good", second.DecisionID);
            as("p1");
            mine = (await pc.getOwnBoard(E)).Challenges.find(entry => entry.EventChallengeID === id)!;
            expect(mine.SolvedAt).toBeTruthy();
        });
    });
}
