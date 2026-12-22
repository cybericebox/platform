import type {OwnBoard} from "@/api/participantChallenges";

export const clockSpreadMs = 2_000;
const calmMs = 30_000;

// How often the board is read again. An empty one is waiting for something: the first tasks just after the start,
// or a part whose button was pressed.
export function boardPollMs(board: OwnBoard | undefined, sinceStartMs: number): number {
    if (!board || board.Challenges.length > 0) return calmMs;
    if (board.Countdown) {
        const left = Date.parse(board.Countdown.StartsAt) - Date.parse(board.ServerNow);
        return Math.min(calmMs, Math.max(3_000, left + 500));
    }
    return sinceStartMs < 60_000 ? 3_000 : 10_000;
}
