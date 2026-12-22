import {describe, expect, it} from "vitest";
import type {OwnBoard} from "@/api/participantChallenges";
import {boardPollMs} from "./boardPoll";
import {scheduleDelay, startSpreadMs} from "../useLiveSchedule";

const board = (patch: Partial<OwnBoard>) => ({Challenges: [], Countdown: null, ServerNow: "2026-10-01T10:00:00Z", ...patch}) as OwnBoard;

describe("boardPollMs", () => {
    it("polls calmly with tasks on screen", () => expect(boardPollMs(board({Challenges: [{} as never]}), 0)).toBe(30_000));
    it("asks soon while the board is empty just after the start", () => expect(boardPollMs(board({}), 4_000)).toBe(3_000));
    it("asks every ten seconds for an empty board later", () => expect(boardPollMs(board({}), 600_000)).toBe(10_000));
    it("asks at the start of a pressed part", () => expect(boardPollMs(board({Countdown: {StartsAt: "2026-10-01T10:00:10Z"}}), 600_000)).toBe(10_500));
});

describe("scheduleDelay", () => {
    it("spreads the pages of one start over seconds", () => {
        const delays = Array.from({length: 400}, (_, index) => scheduleDelay(10_000, 9_000, 0, () => index / 400));
        expect(Math.max(...delays) - Math.min(...delays)).toBeGreaterThan(startSpreadMs * 0.9);
        expect(Math.min(...delays)).toBeGreaterThanOrEqual(1_000);
    });
    it("never waits past the start", () => expect(scheduleDelay(100_000, 99_000, 0)).toBeLessThanOrEqual(1_300 + startSpreadMs));
    it("backs off to ten seconds while the start does not happen", () => expect(scheduleDelay(0, 60_000, 20, () => 0.5)).toBe(10_000));
});
