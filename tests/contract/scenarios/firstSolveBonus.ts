import {describe, it, expect} from "vitest";
import {as, EVENT_ID as E} from "../lib/shim";
import * as manage from "@/api/manage";
import * as challenges from "@/api/participantChallenges";

export function firstSolveBonus() {
    describe("the bonus for the first solves", () => {
        it("is saved with the scoring, shown on a solved task and taken back", async () => {
            as("org");
            const before = await manage.getManageScoring(E);
            const input: manage.ManageScoringInput & {UpdatedAt?: string} = {...before};
            delete input.UpdatedAt;
            const on = await manage.putManageScoring(E, {...input, FirstSolveBonus: [10, 5, 3]});
            expect(on.FirstSolveBonus).toEqual([10, 5, 3]);
            const bonuses: number[] = [];
            for (const actor of ["p1", "p2", "p3"] as const) {
                as(actor);
                const board = await challenges.getOwnBoard(E).catch(() => null);
                for (const task of board?.Challenges ?? []) if (task.SolvedAt) bonuses.push(task.FirstSolveBonus ?? 0);
            }
            if (before.Mode <= 1) expect(bonuses.some(bonus => bonus > 0)).toBe(true);
            as("org");
            const off = await manage.putManageScoring(E, {...input, FirstSolveBonus: [0, 0, 0]});
            expect(off.FirstSolveBonus).toEqual([0, 0, 0]);
        });
    });
}
