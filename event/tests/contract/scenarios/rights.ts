import {describe, it, expect} from "vitest";
import {as, raw, EVENT_ID as E} from "../lib/shim";

const M = "/api/events/" + E + "/manage/";
// Who may read and who may change: a participant nothing, the observer (staff of role 2, called "jury" here) reads without
// answers and writes nothing.
const reads: Record<string, {anon: number; p1: number; jury: number}> = {
    "name": {anon: 401, p1: 403, jury: 200}, "config": {anon: 401, p1: 403, jury: 200}, "participants": {anon: 401, p1: 403, jury: 200}, "teams": {anon: 401, p1: 403, jury: 200},
    "solution-attempts": {anon: 401, p1: 403, jury: 403}, "results-settings": {anon: 401, p1: 403, jury: 200}, "stages": {anon: 401, p1: 403, jury: 200},
    "journal": {anon: 401, p1: 403, jury: 200}, "fairplay/cases": {anon: 401, p1: 403, jury: 200}, "fairplay/reports": {anon: 401, p1: 403, jury: 200},
    "analytics/integrity": {anon: 401, p1: 403, jury: 403}, "participant-preview/board": {anon: 401, p1: 403, jury: 403}, "labs/moderators/board": {anon: 401, p1: 403, jury: 403},
};
const writes: [string, string, unknown][] = [["PUT", "name", {Name: "Changed"}], ["POST", "stages", {Name: "x", OpensAt: "2099-01-01T00:00:00Z", ClosesAt: "2099-01-02T00:00:00Z"}], ["POST", "question-corrections/preview", {ChallengeID: "00000000-0000-4000-8000-000000000001", Kind: "withdraw", Mode: "keep"}], ["PUT", "results/opened", {Opened: true}], ["POST", "teams/roster", {}]];

export function rights() {
    describe("rights", () => {
        for (const who of ["anon", "p1", "jury"] as const) {
            it(who + " reads only what the role allows", async () => {
                as(who);
                const wrong: string[] = [];
                for (const [path, want] of Object.entries(reads)) {
                    const got = (await raw("GET", M + path)).status;
                    if (got !== want[who]) wrong.push(path + ": " + got + " (want " + want[who] + ")");
                }
                expect(wrong).toEqual([]);
            });
            it(who + " changes nothing", async () => {
                as(who);
                const done: string[] = [];
                for (const [method, path, body] of writes) {
                    const got = (await raw(method, M + path, body)).status;
                    if (got < 400 || got >= 500) done.push(method + " " + path + " " + got);
                    expect([401, 403]).toContain(got);
                }
                expect(done).toEqual([]);
            });
        }
    });
}
