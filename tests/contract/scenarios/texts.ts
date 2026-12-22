import {describe, it, expect} from "vitest";
import {randomUUID} from "node:crypto";
import {as, until, EVENT_ID as E} from "../lib/shim";
import {state} from "../lib/state";
import * as pc from "@/api/participantChallenges";
import * as stages from "@/api/manageStages";
import * as run from "@/api/manageRun";

// The kinds of answer the backend has: a flag, a text compared with a value.
const TEXT = "Name the city";

export function texts() {
    describe("answers that are texts", () => {
        it("the seed has a text question", () => {
            state.textName = TEXT;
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
            state.challenges[TEXT] = {ID: text.ID, EventChallengeID: text.EventChallengeID, Hints: text.Hints};
            // A text takes more than a flag: the limit is the server's, and the page shows it.
            expect(text.AnswerMaxBytes).toBe(8192);
        });

        it("a text compared with a value is checked at once", async () => {
            as("p1");
            const wrong = await pc.submitChallenge(E, state.challenges[TEXT].EventChallengeID, "Kyiv", randomUUID());
            expect(wrong.Correct).toBe(false);
            const right = await pc.submitChallenge(E, state.challenges[TEXT].EventChallengeID, "Lviv", randomUUID());
            expect(right.Correct).toBe(true);
        });
    });
}
