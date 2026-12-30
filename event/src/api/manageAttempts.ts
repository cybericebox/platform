import {moderatorsFlag, organisersNamed} from "@/utils/teamName";
import {z} from "zod";
import {ManageApiError, manageApiError} from "@/api/manage";
import {csvFileName, downloadManageCSV} from "@/api/csvDownload";
import {requireApiOrigin} from "@/utils/origins";
import {localToISO} from "@/components/ui/dateTimePicker";
import {list} from "@/api/wire";
import {addSortParams} from "@/components/event/manage/journalSort";
import type {TableSort} from "@/components/event/manage/tableFilterModel";

const id = z.string().uuid();
const attemptSchema = z.object({
    Moderators: moderatorsFlag, ID: id, EventTeamID: id, TeamName: z.string(), TeamChallengeID: id, EventChallengeID: id, ChallengeName: z.string(),
    EventExerciseID: id, UserID: id, ParticipantName: z.string(),
    // The sent answer is not in the list: whether the caller may ask for it (getAttemptAnswer).
    AnswerAvailable: z.boolean().nullish().transform(value => value ?? false), AutomaticCorrect: z.boolean(), Decision: z.enum(["automatic", "accepted", "rejected"]).catch("automatic"),
    DecisionReason: z.string().nullable(), DecidedBy: id.nullable(), DecidedAt: z.string().nullable(),
    Correct: z.boolean(), ReceivedAt: z.string(),
    // Points the attempt brought: only the attempt that solved the task has them.
    Points: z.number().int().nullable().optional().transform(value => value ?? null),
    // The task's flag attempt limit for the team (null = unlimited) and the team's wrong submissions counted against it.
    AttemptsAllowed: z.number().int().nullish().transform(value => value ?? null),
    AttemptsUsed: z.number().int().nullish().transform(value => value ?? 0),
    // The latest verdict (null while there is none): sent back as SeenDecisionID when deciding.
    DecisionID: id.nullish().transform(value => value ?? null),
    DecidedByName: z.string().optional(),
}).transform(organisersNamed("TeamName"));
const pageSchema = z.object({Items: list(attemptSchema), Total: z.number().int(), NextCursor: z.string().optional()});
const decisionSchema = z.object({AttemptID: id, DecisionID: id.optional(), Decision: z.enum(["automatic", "accepted", "rejected"]).catch("automatic"), Reason: z.string(), DecidedBy: id, DecidedAt: z.string(), Correct: z.boolean()});

export type ManageAttempt = z.infer<typeof attemptSchema>;
export type ManageAttemptsPage = z.infer<typeof pageSchema>;
export type AttemptDecision = ManageAttempt["Decision"];

// Filters of the “Attempts” page. Period bounds are the date-time picker's
// wall-clock values in the viewer's time zone, sent as UTC ISO; "" = no bound.
export type AttemptFilters = {teamID: string | null; participantID: string | null; challengeID: string | null; correct: boolean | null; from: string; to: string; search?: string};
export const emptyAttemptFilters: AttemptFilters = {teamID: null, participantID: null, challengeID: null, correct: null, from: "", to: ""};

export const attemptPageSizes = [25, 50, 100];

export function attemptQueryParams(filters: AttemptFilters, cursor: string | null = null, pageSize: number | null = attemptPageSizes[0]): URLSearchParams {
    const params = new URLSearchParams();
    if (pageSize !== null) params.set("pageSize", String(pageSize));
    if (filters.teamID) params.set("teamId", filters.teamID);
    if (filters.participantID) params.set("participantId", filters.participantID);
    if (filters.challengeID) params.set("challengeId", filters.challengeID);
    if (filters.correct !== null) params.set("correct", String(filters.correct));
    if (filters.search?.trim()) params.set("search", filters.search.trim());
    const from = localToISO(filters.from), to = localToISO(filters.to);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (cursor) params.set("cursor", cursor);
    return params;
}

// 400 code 21929: the paging cursor no longer exists; start from the first page.
export class AttemptsCursorError extends ManageApiError {
    constructor() {
        super(400);
    }
}

async function request<T>(eventID: string, path: string, schema: z.ZodType<T>, method = "GET", payload?: unknown): Promise<T> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (response.status === 400) {
        const body = z.object({Status: z.object({Code: z.number()})}).safeParse(await response.json().catch(() => null));
        throw body.success && body.data.Status.Code === 21929 ? new AttemptsCursorError() : new ManageApiError(400);
    }
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}

export function getManageAttempts(eventID: string, filters: AttemptFilters, cursor: string | null, pageSize = attemptPageSizes[0], sort?: TableSort) {
    const params = attemptQueryParams(filters, cursor, pageSize);
    addSortParams(params, sort);
    return request(eventID, `solution-attempts?${params}`, pageSchema);
}

/** What one attempt sent, asked only when the person opens it. */
export const getAttemptAnswer = (eventID: string, attemptID: string) =>
    request(eventID, `solution-attempts/${encodeURIComponent(attemptID)}/answer`, z.object({Answer: z.string()}));

/** What was right for the team of one attempt, asked only when the person opens it. */
export const getAttemptRightAnswer = (eventID: string, attemptID: string) =>
    request(eventID, `solution-attempts/${encodeURIComponent(attemptID)}/right-answer`, z.object({Answers: z.array(z.string())}));

// “Annul solve”: rejects every accepted attempt of the team+challenge
// pair at once. 409 NothingToAnnul when the pair has no accepted attempt.
export function annulManageSolve(eventID: string, teamID: string, challengeID: string, reason: string) {
    return request(eventID, "solution-attempts/annul", z.object({TeamID: id, ChallengeID: id, Rejected: z.number().int()}), "POST", {TeamID: teamID, ChallengeID: challengeID, Reason: reason});
}

export function downloadAttemptsCSV(eventID: string, filters: AttemptFilters) {
    const query = attemptQueryParams(filters, null, null).toString();
    return downloadManageCSV(eventID, `solution-attempts/export.csv${query ? `?${query}` : ""}`, csvFileName("attempts"));
}

// seenDecisionID: the DecisionID of the answer as the person saw it; another verdict meanwhile is a 409 whose context
// says who gave it (decided_by) and when (decided_at).
// The reason is left out when there is none (accepting an answer needs none).
export function decideManageAttempt(eventID: string, attemptID: string, decision: AttemptDecision, reason: string, seenDecisionID?: string | null) {
    return request(eventID, `solution-attempts/${encodeURIComponent(attemptID)}/decision`, decisionSchema, "PATCH", {Decision: decision, ...(reason ? {Reason: reason} : {}), ...(seenDecisionID ? {SeenDecisionID: seenDecisionID} : {})});
}
