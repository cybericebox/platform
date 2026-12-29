import type {OwnBoard} from "@/api/participantChallenges";

export const clockSpreadMs = 2_000;
const calmMs = 30_000;

// How often the board is read again. An empty one is waiting for something: the first tasks just after the start,
// or a part whose button was pressed.
// The server answers «not yet». Far from the start the schedule of the page tells when it comes (and reads the board
// again then); near it, or past it while a part waits for its button, the board is asked itself.
export function closedBoardPollMs(untilStartMs: number): number {
    return untilStartMs > 60_000 ? 60_000 : 10_000;
}

export function boardPollMs(board: OwnBoard | undefined, sinceStartMs: number, finished = false): number {
    // After the finish the tasks on screen change only by a correction of the organizers.
    if (finished && board && board.Challenges.length > 0) return 2 * calmMs;
    if (!board || board.Challenges.length > 0) return calmMs;
    if (board.Countdown) {
        const left = Date.parse(board.Countdown.StartsAt) - Date.parse(board.ServerNow);
        return Math.min(calmMs, Math.max(3_000, left + 500));
    }
    return sinceStartMs < 60_000 ? 3_000 : 10_000;
}
