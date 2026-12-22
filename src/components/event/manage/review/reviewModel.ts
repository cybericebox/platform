import type {ManageApiError} from "@/api/manage";
import type {ManageAttempt} from "@/api/manageAttempts";

export const reviewKey = (eventID: string) => ["event-answer-review", eventID];
export const reviewCountKey = (eventID: string) => ["event-answer-review-count", eventID];

// The oldest answer waits longest: it goes first.
export const inQueueOrder = (items: ManageAttempt[]) => [...items].sort((a, b) => Date.parse(a.ReceivedAt) - Date.parse(b.ReceivedAt) || a.ID.localeCompare(b.ID));

// Another reviewer got there first (409): the server says who and when. The nil id means nobody has a verdict.
export type AlreadyDecided = {at: string | null; by: string | null; byName: string | null};
export function alreadyDecided(error: unknown): AlreadyDecided | null {
    const failure = error as Partial<ManageApiError> | null;
    if (!failure || failure.status !== 409) return null;
    const context = failure.context ?? {};
    return {at: typeof context.decided_at === "string" ? context.decided_at : null, by: typeof context.decided_by === "string" ? context.decided_by : null, byName: typeof context.decided_by_name === "string" && context.decided_by_name ? context.decided_by_name : null};
}

export const decisionTime = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString("uk-UA", {hour: "2-digit", minute: "2-digit", hour12: false}) : "";
