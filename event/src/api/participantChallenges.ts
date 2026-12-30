import {readOnce} from "@/utils/readOnce";
import {z} from "zod";
import {ApiErrorCode, readApiErrorCode, readRetryAfter} from "@/api/apiErrors";
import {fetchIdempotentWithRetry} from "@/api/idempotentRetry";
import {LabRuntimeSchema, type LabRuntime} from "@/api/manageLabs";
import {LabLifecycleSchema, revisionSchema, type LabLifecycle} from "@/api/labLifecycle";
import {t} from "@/i18n/t";
import {requireApiOrigin} from "@/utils/origins";

const id = z.string().uuid();
const attachmentSchema = z.object({file_id: id, name: z.string()});
// How much a hint helps; the event sets its price.
export const HINT_LEVELS = ["nudge", "direction", "steps", "near_solution"] as const;
export type HintLevel = (typeof HINT_LEVELS)[number];
export const hintLevelSchema = z.enum(HINT_LEVELS).catch("nudge");
// Content arrives only once the team unlocked the hint (moderators see every text);
// it is a serialized rich-text document, or plain text from older exercises.
// Cost is what the team pays now, or what it paid. Level comes only on the
// moderators board; participants never receive it (default fills the gap).
export const hintSchema = z.object({
    ID: z.string(), Level: hintLevelSchema.default("nudge"), Cost: z.number().int().nullish().transform(value => value ?? 0), Unlocked: z.boolean().nullish().transform(value => value ?? false),
    Content: z.string().nullish().transform(value => value ?? null),
    UnlockedAt: z.string().nullish().transform(value => value ?? null),
    UnlockedByName: z.string().nullish().transform(value => value ?? ""),
});
// A description placeholder as the exercise stores it (snake_case, like the rest of the snapshot).
export const placeholderSchema = z.object({
    key: z.string().nullish().transform(value => value ?? ""),
    kind: z.string(),
    ip_reference: z.string().optional(),
    // gateway.subnet, and ip by a gateway: the name of the gateway device.
    gateway: z.string().optional(),
    octets_1to3: z.string().optional(),
    last_octet: z.number().int().optional(),
    show_mask: z.boolean().optional(),
    as_link: z.boolean().optional(),
    scheme: z.string().optional(),
    port: z.number().int().optional(),
    path: z.string().optional(),
    device_name: z.string().optional(),
    // external.link: the kind of the device entry the author chose (empty = http).
    access: z.string().optional(),
});
export type SnapshotPlaceholder = z.infer<typeof placeholderSchema>;
// How the answer is typed: a flag is one line (ICE{...}); a text is several lines. InputHint is the author's words for the empty field.
const answerItemSchema = z.object({id: z.string(), text: z.string()});
export type AnswerItem = z.infer<typeof answerItemSchema>;
export const answerOptionsSchema = z.object({
    // one: one option of several; many: any number of them; match: each left item with one of the right ones.
    type: z.enum(["flag", "text", "one", "many", "match"]).catch("flag"),
    // Ids and texts in the order of this team; nothing says what is right.
    options: z.array(answerItemSchema).optional(),
    left: z.array(answerItemSchema).optional(),
    right: z.array(answerItemSchema).optional(),
    input_hint: z.string().nullish().transform(value => value ?? ""),
});
export type AnswerOptions = z.infer<typeof answerOptionsSchema>;
// One block of a theory task. A video of a provider is named by provider and id, never by an address.
// The poster or the subtitles of a film: a file of the task, shown inside the page like the film.
const mediaRefSchema = z.object({file_id: id}).optional().catch(undefined);
const captionSchema = z.string().optional().catch(undefined);
const contentBlockSchema = z.discriminatedUnion("type", [
    z.object({type: z.literal("text"), doc: z.unknown()}),
    z.object({type: z.literal("image"), file_id: id, alt: z.string().nullish().transform(value => value ?? ""), caption: captionSchema}),
    z.object({type: z.literal("video"), file_id: id, title: z.string().nullish().transform(value => value ?? ""), caption: captionSchema, poster: mediaRefSchema, subtitles: mediaRefSchema}),
    z.object({type: z.literal("embed"), provider: z.enum(["youtube", "vimeo"]), video_id: z.string(), title: z.string().nullish().transform(value => value ?? ""), caption: captionSchema, poster: mediaRefSchema}),
    z.object({type: z.literal("file"), file_id: id, name: z.string().nullish().transform(value => value ?? "")}),
]);
export type ContentBlock = z.infer<typeof contentBlockSchema>;
const snapshotSchema = z.object({
    name: z.string(),
    // theory: only read, no answer and no points.
    kind: z.enum(["practice", "theory"]).optional().catch(undefined),
    content: z.array(contentBlockSchema).optional(),
    answer: answerOptionsSchema.nullish().catch(null).transform(value => value ?? {type: "flag" as const, input_hint: ""}),
    description: z.unknown().optional(),
    difficulty: z.enum(["elementary", "easy", "medium", "hard", "expert"]).catch("medium"),
    attachments: z.array(attachmentSchema).nullish().transform(value => value ?? []),
    placeholders: z.array(placeholderSchema).nullish().transform(value => value ?? []),
});
export const lastAnswerSchema = z.object({Answer: z.string(), Correct: z.boolean(), At: z.string(), ByName: z.string().nullish().transform(value => value ?? "")});
const fileSchema = z.object({FileID: id, Name: z.string(), Size: z.number().int().nullish().transform(value => value ?? 0)});
const prerequisiteSchema = z.object({EventChallengeID: id, Name: z.string(), Solved: z.boolean()});
export const challengeSchema = z.object({
    PreviewSelectionID: z.string().optional(),
    PreviewTaskID: z.string().optional(),
    PreviewRunID: z.string().nullish(),
    PreviewDynamic: z.boolean().optional(),
    PreviewCanStart: z.boolean().optional(),
    PreviewExpiresAt: z.string().nullish(),
    PreviewAttempts: z.number().int().optional(),
    PreviewCorrectAttempts: z.number().int().optional(),
    // The demonstration's solve would be the first of the task among the teams of the results.
    PreviewFirstBlood: z.boolean().optional(),
    ID: id,
    EventChallengeID: id,
    // Every new question has its pinned attachment identity, including static ones.
    // Legacy absence remains unknown; a question ID cannot identify a shared Lab.
    EventExerciseID: id.nullish().transform(value => value ?? null),
    Lab: LabLifecycleSchema.nullish().transform(value => value ?? null),
    Snapshot: snapshotSchema,
    Readiness: z.number().int(),
    // The theory task was read to the end by this person.
    Read: z.boolean().optional(),
    SolvedAt: z.string().nullable(),
    // Null while unsolved. AwardedPoints is what the solve earned after the hint penalty (0 for practice), SolvedBy who sent the answer.
    AwardedPoints: z.number().nullish().transform(value => value ?? null),
    HintPenalty: z.number().nullish().transform(value => value ?? null),
    // The part of AwardedPoints for being among the first three solves.
    FirstSolveBonus: z.number().int().optional(),
    SolvedBy: z.object({UserID: z.string(), Name: z.string()}).nullish().transform(value => value ?? null),
    Points: z.number().int(),
    Order: z.number().int(),
    ModuleName: z.string(),
    Infrastructure: z.boolean().nullish().transform(value => value ?? false),
    HintsEnabled: z.boolean().nullish().transform(value => value ?? false),
    Locked: z.boolean().nullish().transform(value => value ?? false),
    // Client-only, set by the test-mode board: why a locked card waits, and whether a launch is under way.
    LockedNote: z.string().optional(),
    // Set by the page when no task of the board gives points: no points are named anywhere then.
    NoPoints: z.boolean().optional(),
    LockedBusy: z.boolean().optional(),
    Prerequisites: z.array(prerequisiteSchema).nullish().transform(value => value ?? []),
    Files: z.array(fileSchema).nullish().transform(value => value ?? null),
    // The files of the file blocks of a theory task, with their sizes.
    ContentFiles: z.array(fileSchema).optional(),
    SolveCount: z.number().int().nullish().transform(value => value ?? null),
    Hints: z.array(hintSchema).nullish().transform(value => value ?? []),
    HintCostTotal: z.number().int().nullish().transform(value => value ?? 0),
    // The team's wrong submissions allowed on the task and what remains; null when unlimited or already solved.
    MaxAttempts: z.number().int().nullish().transform(value => value ?? null),
    AttemptsLeft: z.number().int().nullish().transform(value => value ?? null),
    // Moderators board only: the challenge is (not yet) on the participants' board.
    BoardPublished: z.boolean().optional(),
    // The stage of the task's set (null: the whole event). Closed: the stage closed (visible, no
    // submissions or hints).
    StageID: id.nullish().transform(value => value ?? null),
    Closed: z.boolean().nullish().transform(value => value ?? false),
    // The organizers withdrew the question: its text stays readable, it takes no answers and no hints.
    Withdrawn: z.boolean().nullish().transform(value => value ?? false),
    // The longest answer in bytes the server takes for this question; null while the server does not say.
    AnswerMaxBytes: z.number().int().positive().nullish().catch(null).transform(value => value ?? null),
    // The own team's newest answer to the task; null when the event hides it or there is none.
    LastAnswer: lastAnswerSchema.nullish().transform(value => value ?? null),
});
// A big task of the board (the exercise of the event): where it stands, what keeps it closed and how far the team is.
// A closed task sends no story and no questions; Total may be null then, so nothing is given away.
export const BIG_TASK_STATES = ["open", "closed", "over"] as const;
export const BIG_TASK_REASONS = ["", "time", "button", "dependency", "confirmation", "part"] as const;
export const bigTaskSchema = z.object({
    ID: id, Name: z.string(),
    Story: z.unknown().nullish().transform(value => value ?? null),
    // The values of the lab the story names, filled like the placeholders of a task.
    StoryPlaceholders: z.array(placeholderSchema).nullish().transform(value => value ?? []),
    // A path of the API (/api/events/{e}/teams/exercises/{id}/cover): the address of the API goes in front. Only here, never on a question.
    CoverURL: z.string().nullish().transform(value => value ? (value.startsWith("/") ? `${requireApiOrigin()}${value}` : value) : null),
    // The drawn cover the backend chose; absent while the task is closed.
    Cover: z.object({Objects: z.array(z.string()).nullish(), Seed: z.string().nullish()}).nullish(),
    Order: z.number().int().nullish().transform(value => value ?? 0),
    // The tags of the module, only when the organizer shows them; none while it is closed.
    Tags: z.array(z.string()).nullish().transform(value => value ?? []),
    State: z.enum(BIG_TASK_STATES).catch("open"),
    Reason: z.enum(BIG_TASK_REASONS).catch(""),
    OpensAt: z.string().nullish().transform(value => value ?? null),
    ClosesAt: z.string().nullish().transform(value => value ?? null),
    After: z.array(z.object({ID: id, Name: z.string()})).nullish().transform(value => value ?? []),
    Total: z.number().int().nullish().transform(value => value ?? null),
    Solved: z.number().int().nullish().transform(value => value ?? 0),
    // The files of the whole module; none while it is closed.
    Files: z.array(fileSchema).nullish().transform(value => value ?? []),
});
export type BigTaskInfo = z.infer<typeof bigTaskSchema>;
// A page or a form the organizer marked «blocks until done», and what it blocks, as capabilities: challenge.view (the
// tasks with everything in them: answers, hints and stands).
export const BLOCKS_VIEW = "challenge.view";
export const blockingSchema = z.object({
    Kind: z.enum(["page", "form", "fields"]).catch("page"), ID: z.string().nullish().transform(value => value ?? ""), Slug: z.string().nullish().transform(value => value ?? ""), Title: z.string().nullish().transform(value => value ?? ""),
    Blocks: z.array(z.string()).nullish().transform(value => value ?? []),
});
export type BoardBlocking = z.infer<typeof blockingSchema>;
// New obligatory fields are filled where the person's or the team's own answers are.
export const blockingHref = (blocking: BoardBlocking) => blocking.Kind === "fields" ? (blocking.Slug === "team" ? "/team" : "/profile") : blocking.Kind === "form" ? `/forms${blocking.ID ? `?form=${encodeURIComponent(blocking.ID)}` : ""}` : `/${blocking.Slug}`;
// The items that hold one capability back.
export const blockingOf = (list: BoardBlocking[] | null | undefined, capability: string) => (list ?? []).filter(item => item.Blocks.includes(capability));
// Only opened stages are sent; an upcoming one never is.
const boardStageSchema = z.object({
    ID: id, Name: z.string(), OpensAt: z.string().nullish().transform(value => value ?? null), ClosesAt: z.string().nullish().transform(value => value ?? null),
    State: z.enum(["open", "closed"]).catch("closed"),
});
// The open stage with its own closing countdown when visible. Last is its place in the order,
// and does not imply that closing the stage finishes the event.
const currentStageSchema = z.object({
    ID: id, Name: z.string(), OpensAt: z.string().nullish().transform(value => value ?? null),
    EndsAt: z.string().nullish().transform(value => value ?? null), Last: z.boolean().nullish().transform(value => value ?? false),
});
const optionalTime = z.string().nullish().transform(value => value ?? null);
// The participant board: tasks plus the stage context. The clocks count against ServerNow; the board is refetched at NextChangeAt.
export const ownBoardSchema = z.object({
    Challenges: z.array(challengeSchema).nullish().transform(value => value ?? []),
    Stages: z.array(boardStageSchema).nullish().transform(value => value ?? []),
    ServerNow: z.string(),
    BigTasks: z.array(bigTaskSchema).nullish().transform(value => value ?? []),
    Blocking: z.array(blockingSchema).nullish().transform(value => value ?? []),
    CurrentStage: currentStageSchema.nullish().transform(value => value ?? null),
    // Between the press of the button of a part and its start: only the moment, no name and no task. Waiting: a part is open and the team is not in it.
    Countdown: z.object({StartsAt: z.string()}).nullish().transform(value => value ?? null),
    Waiting: z.boolean().nullish().transform(value => value ?? false),
    // The start of the next stage, only during a break.
    NextOpensAt: optionalTime,
    // A break with another part still to come; its start is unknown when the organizer presses it by hand.
    NextPartPending: z.boolean().optional(),
    NextChangeAt: optionalTime,
});
export const submissionSchema = z.object({
    Correct: z.boolean(), FirstSolve: z.boolean().nullish().transform(value => value ?? false),
    LastAnswer: lastAnswerSchema.nullish().transform(value => value ?? null),
    Lab: LabLifecycleSchema.nullish().transform(value => value ?? null),
});
const solveSchema = z.object({TeamName: z.string(), NameHidden: z.boolean().optional(), SolvedAt: z.string(), Own: z.boolean(), FirstBlood: z.boolean().nullish().transform(value => value ?? false), Hidden: z.boolean().optional()})
    .transform(row => row.NameHidden ? {...row, TeamName: t("scoreboard.nameHidden")} : row);
export const solvesPageSchema = z.object({
    Total: z.number().int().nullish().transform(value => value ?? 0),
    Frozen: z.boolean().nullish().transform(value => value ?? false),
    Items: z.array(solveSchema).nullish().transform(value => value ?? []),
    NextCursor: id.nullish().transform(value => value ?? null),
    // An organiser reads names the participants are not shown.
    HiddenFromParticipants: z.boolean().optional(),
});
export const SOLVES_PAGE_SIZE = 30;
export type OwnChallenge = z.infer<typeof challengeSchema>;
export type OwnBoard = z.infer<typeof ownBoardSchema>;
export type BoardStage = z.infer<typeof boardStageSchema>;
export type CurrentStage = z.infer<typeof currentStageSchema>;
export type ChallengeSubmission = z.infer<typeof submissionSchema>;
export type ChallengeSolve = z.infer<typeof solveSchema>;
export type ChallengeSolvesPage = z.infer<typeof solvesPageSchema>;
export type ChallengeFile = {FileID: string; Name: string; Size: number};
export type ChallengeHint = z.infer<typeof hintSchema>;

export class ParticipantChallengeError extends Error {
    // context: the error's public context (e.g. the running labs of a test-lab cap refusal).
    constructor(readonly status: number, readonly code?: number, readonly retryAfter?: number, readonly context?: Record<string, unknown>) {
        super(`Participant challenge request failed: ${status}`);
    }
}

// Files with sizes; responses from before W3 carry only the snapshot names.
export function challengeFiles(challenge: OwnChallenge): ChallengeFile[] {
    return challenge.Files ?? challenge.Snapshot.attachments.map(file => ({FileID: file.file_id, Name: file.name, Size: 0}));
}

export function moduleFileUrl(eventID: string, moduleID: string, fileID: string): string {
    return `${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/teams/exercises/${encodeURIComponent(moduleID)}/files/${encodeURIComponent(fileID)}`;
}

function baseUrl(eventID: string): string {
    const api = requireApiOrigin();
    return `${api}/api/events/${encodeURIComponent(eventID)}/teams/challenges`;
}

async function failure(response: Response): Promise<ParticipantChallengeError> {
    return new ParticipantChallengeError(response.status, await readApiErrorCode(response), readRetryAfter(response));
}

const readOwnBoard = readOnce(async url => {
    const response = await fetch(url, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await failure(response);
    return z.object({Data: ownBoardSchema}).parse(await response.json()).Data;
});

export async function getOwnBoard(eventID: string): Promise<OwnBoard> {
    return readOwnBoard(`${baseUrl(eventID)}/mine`);
}

// Who solved a challenge, oldest first (first blood on top), one cursor page at a
// time. The moderators board reads the organizer preview of the same list.
// Closed results answer 403 with the results-denied code.
export async function getChallengeSolves(eventID: string, challengeID: string, cursor: string | null = null, moderators = false): Promise<ChallengeSolvesPage> {
    const params = new URLSearchParams({pageSize: String(SOLVES_PAGE_SIZE)});
    if (cursor) params.set("cursor", cursor);
    const path = moderators
        ? `${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/labs/moderators/challenges/${encodeURIComponent(challengeID)}/solves`
        : `${baseUrl(eventID)}/${encodeURIComponent(challengeID)}/solves`;
    const response = await fetch(`${path}?${params}`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await failure(response);
    return z.object({Data: solvesPageSchema}).parse(await response.json()).Data;
}

// What is sent: the typed text, the chosen options, or the pairs of a matching table (by the ids of the snapshot).
export type AnswerInput = string | {Options: string[]} | {Matches: {Left: string; Right: string}[]};
export const answerBody = (answer: AnswerInput) => typeof answer === "string" ? {Answer: answer} : answer;

// The server replays a completed answer with the same key instead of counting a new attempt, so an
// overloaded or still-running answer is sent again with that key (the caller keeps it for a manual retry).
export async function submitChallenge(eventID: string, challengeID: string, answer: AnswerInput, idempotencyKey: string): Promise<ChallengeSubmission> {
    const response = await fetchIdempotentWithRetry(() => fetch(`${baseUrl(eventID)}/${encodeURIComponent(challengeID)}/submit`, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json", "Idempotency-Key": idempotencyKey},
        body: JSON.stringify(answerBody(answer)),
    }), {inProgressCode: ApiErrorCode.AnswerInProgress});
    if (!response.ok) throw await failure(response);
    return z.object({Data: submissionSchema}).parse(await response.json()).Data;
}

export async function getOwnChallengeLab(eventID: string, challengeID: string): Promise<LabRuntime> {
    const response = await fetch(`${baseUrl(eventID)}/${encodeURIComponent(challengeID)}/lab`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await failure(response);
    return z.object({Data: LabRuntimeSchema}).parse(await response.json()).Data;
}

// What opens one web device of a task's lab: the endpoint https://<device>-<code>.<base>/_auth (no query) and a grant.
// The grant is short-lived, so it is fetched on every click and never kept. The page posts it in a form body
// (never in a URL) and the lab proxy turns it into its own cookie on the lab domain; the platform sets none.
// Staff testing tasks as the moderators team use the manage route.
export async function openLabLink(eventID: string, challengeID: string, device: string, port: number, moderators = false, expectedLab?: Pick<LabLifecycle, "ID" | "Revision">, screen = false): Promise<{url: string; grant: string; expiresAt: number; labID: string | null; revision: string | null}> {
    const path = moderators
        ? `${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/labs/moderators/challenges/${encodeURIComponent(challengeID)}`
        : `${baseUrl(eventID)}/${encodeURIComponent(challengeID)}`;
    const response = await fetch(`${path}/lab/link`, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json"},
        // The screen of a virtual machine has no port: it is asked for by its access kind.
        body: JSON.stringify(screen ? {Device: device, Access: "vnc"} : {Device: device, Port: port}),
    });
    if (!response.ok) throw await failure(response);
    const schema = z.object({
        URL: z.string().refine(value => !/[?#]/.test(value)), Grant: z.string().min(1), ExpiresAt: z.string(),
        LabID: id.nullish().transform(value => value ?? null),
        Revision: revisionSchema.nullish().transform(value => value ?? null),
    }).refine(data => !expectedLab || (data.LabID === expectedLab.ID && data.Revision === expectedLab.Revision));
    const data = z.object({Data: schema}).parse(await response.json()).Data;
    return {url: data.URL, grant: data.Grant, expiresAt: new Date(data.ExpiresAt).getTime(), labID: data.LabID, revision: data.Revision};
}

// Idempotent per team: a repeat returns the first unlock. Cost is 0 once solved or finished.
// seenCost is the price on the screen: when the hint costs something else now, nothing is taken and the
// answer is the hint still shut (Unlocked false) with its price.
export async function unlockChallengeHint(eventID: string, challengeID: string, hintID: string, seenCost: number): Promise<ChallengeHint> {
    const response = await fetch(`${baseUrl(eventID)}/${encodeURIComponent(challengeID)}/hints/${encodeURIComponent(hintID)}/unlock`, {
        method: "POST", credentials: "include", cache: "no-store", headers: {Accept: "application/json", "Content-Type": "application/json"},
        body: JSON.stringify({ExpectedCost: seenCost}),
    });
    if (!response.ok) throw await failure(response);
    return z.object({Data: hintSchema}).parse(await response.json()).Data;
}

// A theory task was read to the end. A repeat keeps the first time.
export async function markTheoryRead(eventID: string, challengeID: string): Promise<void> {
    const response = await fetch(`${baseUrl(eventID)}/${encodeURIComponent(challengeID)}/read`, {method: "POST", credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await failure(response);
}

// A picture or film of a theory task, shown inside the page.
export const challengeMediaUrl = (eventID: string, challengeID: string, fileID: string) => `${baseUrl(eventID)}/${encodeURIComponent(challengeID)}/media/${encodeURIComponent(fileID)}`;

export function challengeAttachmentUrl(eventID: string, challengeID: string, fileID: string): string {
    return `${baseUrl(eventID)}/${encodeURIComponent(challengeID)}/files/${encodeURIComponent(fileID)}`;
}

// Manual lifecycle commands belong to the authenticated team's Lab, not a question.
// Deduplicated by the key like an answer, so they are sent again the same way.
async function changeOwnLab(eventID: string, labID: string, action: "stop" | "restart", revision: string, idempotencyKey: string): Promise<LabLifecycle> {
    const response = await fetchIdempotentWithRetry(() => fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/teams/labs/${encodeURIComponent(labID)}/${action}`, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json"},
        body: JSON.stringify({Revision: revision, IdempotencyKey: idempotencyKey}),
    }), {inProgressCode: ApiErrorCode.LabCommandInProgress});
    if (!response.ok) throw await failure(response);
    return z.object({Data: z.object({Lab: LabLifecycleSchema.refine(lab => lab.ID === labID)})}).parse(await response.json()).Data.Lab;
}
export const stopOwnLab = (eventID: string, labID: string, revision: string, key: string) => changeOwnLab(eventID, labID, "stop", revision, key);
export const restartOwnLab = (eventID: string, labID: string, revision: string, key: string) => changeOwnLab(eventID, labID, "restart", revision, key);
