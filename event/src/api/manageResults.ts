import {z} from "zod";
import {readRetryAfter} from "@/api/apiErrors";
import {ManageApiError, manageApiError} from "@/api/manage";
import {bannerLevels} from "@/api/manageBanners";
import {csvFileName, downloadManageCSV} from "@/api/csvDownload";
import type {ResultsAvailability} from "@/types/resultsAvailability";
import {t} from "@/i18n/t";
import {apiOrigin, requireApiOrigin} from "@/utils/origins";
import {list} from "@/api/wire";
import {versionedRead, versionedWrite} from "@/api/versioned";

const id = z.string().uuid();
const scoreboardEntrySchema = z.object({
    Rank: z.number().int(), TeamID: id, TeamName: z.string(), NameHidden: z.boolean().optional(), Points: z.number().int(), Solved: z.number().int().nullish().transform(value => value ?? 0),
    // The questions solved in every big task of the snapshot's BigTasks, in the same order; only when a table shows them.
    TaskDone: z.array(z.number().int()).optional(),
}).transform(entry => entry.NameHidden ? {...entry, TeamName: t("scoreboard.nameHidden")} : entry);
const timelineEntrySchema = z.object({EventTeamID: id, EventChallengeID: id, ChallengeName: z.string(), Points: z.number().int(), SolvedAt: z.string()});
// The overall rating of the event: the parts that count (only those that have begun and have a weight) and the teams
// ranked by it, each with its standing in every part it takes part in.
const ratingSchema = z.object({
    Scopes: list(z.object({PartID: id, Name: z.string(), Weight: z.number().int()})),
    Entries: z.array(z.object({
        Place: z.number().int(), TeamID: id, TeamName: z.string(), NameHidden: z.boolean().nullish().transform(value => value ?? false), Rating: z.number(), Points: z.number().int(),
        Parts: z.array(z.object({PartID: id, Points: z.number().int(), Rating: z.number(), Place: z.number().int()})).nullish().transform(value => value ?? []),
    })),
});
// A big task of the progress columns: its questions and the team that finished it first.
const bigTaskSchema = z.object({ID: id, Name: z.string(), Total: z.number().int(), FirstTeamID: id.nullish()});
export const freezeSchema = z.object({
    Enabled: z.boolean(), FrozenAt: z.string().nullable(), FinishAt: z.string().nullable(), OpenedAt: z.string().nullable(),
    Active: z.boolean(), Applied: z.boolean().nullish().transform(value => value ?? false),
    BannerText: z.string().nullish().transform(value => value ?? ""), BannerLevel: z.enum(bannerLevels).default("warning"),
});
const displaySchema = z.object({ChartEnabled: z.boolean(), ChartTeams: z.number().int(), RowsLimit: z.number().int().nullable(), OwnPointsHidden: z.boolean().optional()});
const noFreeze = {Enabled: false, FrozenAt: null, FinishAt: null, OpenedAt: null, Active: false, Applied: false, BannerText: "", BannerLevel: "warning" as const};
export const resultsSnapshotSchema = z.object({
    Revision: z.number().int(), Scoreboard: list(scoreboardEntrySchema), Timeline: list(timelineEntrySchema),
    TotalTeams: z.number().int().optional(),
    // The published tasks count: the live screen (view=live) only.
    Tasks: z.number().int().optional(),
    // The full value of the published tasks, for the rings and bars of the live screen (view=live only).
    MaxPoints: z.number().int().optional(),
    // Ready numbers about the solves for a reader who gets no solve list (a screen or a results block).
    Facts: z.object({Solves: z.number().int(), SolvedTasks: z.number().int(), FirstSolve: timelineEntrySchema.nullish()}).nullish(),
    // The overall rating; absent while no part counts in it, and for a screen whose table does not ask for it.
    Rating: ratingSchema.nullish(),
    // The big tasks of the progress columns of a table; absent unless a table shows them.
    BigTasks: z.array(bigTaskSchema).optional(),
    // The event state the cut was made for (a screen shows its own screen per state); absent for staff.
    Scene: z.enum(["before", "running", "frozen", "finished"]).optional().catch(undefined),
    Freeze: freezeSchema.default(noFreeze),
    Display: displaySchema.default({ChartEnabled: true, ChartTeams: 10, RowsLimit: null}),
}).transform(value => ({...value, TotalTeams: value.TotalTeams ?? value.Scoreboard.length}));

export type ManageResultsSnapshot = z.output<typeof resultsSnapshotSchema>;
export type ResultsFreeze = z.infer<typeof freezeSchema>;
export type ResultsView = "page" | "live";
// A reader who is not staff reads results through a results block of a
// published page: the page decides who sees them, the block's screen what.
export type ResultsBlockRef = {page: string; block: string};
function blockParams(block: ResultsBlockRef | undefined, params: URLSearchParams): URLSearchParams {
    if (block) {params.set("page", block.page); params.set("block", block.block);}
    return params;
}

const deniedReasons: Record<number, ResultsAvailability> = {61213: "hidden", 61214: "participants_only", 61215: "not_started"};

// 403 on /results names why the board is closed to this viewer.
export class ResultsUnavailableError extends ManageApiError {
    constructor(readonly reason: ResultsAvailability) {
        super(403);
    }
}

function apiBase(): string {
    const api = requireApiOrigin();
    return `${api}/api`;
}

// The public snapshot. `view: "live"` is the projector screen (W9): nothing is
// trimmed and the freeze follows the live setting.
export async function getManageResults(eventID: string, view: ResultsView = "page", block?: ResultsBlockRef): Promise<ManageResultsSnapshot> {
    const params = blockParams(block, new URLSearchParams(view === "live" ? {view: "live"} : {}));
    const query = params.size ? `?${params}` : "";
    const response = await fetch(`${apiBase()}/events/${encodeURIComponent(eventID)}/results${query}`, {
        // The page polls: "no-cache" revalidates with the ETag, so an unchanged
        // snapshot is a 304 served from the browser cache.
        credentials: "include", cache: view === "page" ? "no-cache" : "no-store", headers: {Accept: "application/json"},
    });
    if (response.status === 403) {
        const body = z.object({Status: z.object({Code: z.number()})}).safeParse(await response.json().catch(() => null));
        const reason = body.success ? deniedReasons[body.data.Status.Code] : undefined;
        throw reason ? new ResultsUnavailableError(reason) : new ManageApiError(403);
    }
    if (!response.ok) throw new ManageApiError(response.status, undefined, readRetryAfter(response));
    return z.object({Data: resultsSnapshotSchema}).parse(await response.json()).Data;
}

// SSE of result changes after the given snapshot revision. EventSource cannot
// send Last-Event-ID on the first connect, so the cursor goes in the query.
export function resultsLiveURL(eventID: string, revision: number, view: ResultsView = "page", block?: ResultsBlockRef): string | null {
    if (!apiOrigin) return null;
    const params = blockParams(block, new URLSearchParams({lastEventId: String(revision)}));
    if (view === "live") params.set("view", "live");
    return `${apiOrigin}/api/events/${encodeURIComponent(eventID)}/results/live?${params}`;
}

export const moderatorTeamSchema = z.object({
    Rank: z.number().int().nullable(), TeamID: id, Name: z.string(), RealName: z.string(), Pseudonym: z.string().nullable(),
    Individual: z.boolean(), Hidden: z.boolean(),
    // The hidden moderators team: Name is empty, it has no rank.
    Moderators: z.boolean().nullish().transform(value => value ?? false), Admitted: z.boolean(), Points: z.number().int(), Solved: z.number().int(), LastSolveAt: z.string().nullable(),
    Hints: z.number().int().nullish().transform(value => value ?? 0), HintPoints: z.number().int().nullish().transform(value => value ?? 0),
    Solves: z.array(z.object({ChallengeID: id, ChallengeName: z.string(), Points: z.number().int(), SolvedAt: z.string(), FirstBlood: z.boolean()})).default([]),
});
const moderatorResultsSchema = z.object({
    Revision: z.number().int(), GeneratedAt: z.string(), Freeze: freezeSchema,
    // The participants read the board now: the event runs or finished and its results are not hidden.
    ParticipantsSee: z.boolean(),
    Counts: z.object({Ranked: z.number().int(), Hidden: z.number().int(), NotAdmitted: z.number().int()}),
    Teams: list(moderatorTeamSchema),
});
export type ModeratorResults = z.infer<typeof moderatorResultsSchema>;
export type ModeratorResultsTeam = z.infer<typeof moderatorTeamSchema>;
export type ModeratorResultsSolve = ModeratorResultsTeam["Solves"][number];

const settingsSchema = z.object({
    ScoreboardVisibility: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    FreezeEnabled: z.boolean(), FreezeMinutes: z.number().int(), FreezeStartMode: z.enum(["before_finish", "at_time"]), FreezeAt: z.string().nullable(), FreezeEndMode: z.enum(["at_finish", "manual"]).default("at_finish"), LiveFreeze: z.boolean(),
    FreezeBannerText: z.string().nullish().transform(value => value ?? ""), FreezeBannerLevel: z.enum(bannerLevels).default("warning"),
    ChartEnabled: z.boolean(), ChartTeams: z.number().int(), RowsLimit: z.number().int().nullable(),
    OpenedAt: z.string().nullable(), Freeze: freezeSchema,
    // The notice «the results are published»: when it was sent and how many get it (null: the server has no such notice).
    NoticeSentAt: z.string().nullish().transform(value => value ?? null), NoticeRecipients: z.number().int().nullish().transform(value => value ?? null),
    // What participants see; each takes effect at once on the server and is saved apart from the rest of the form.
    SolvesVisibility: z.enum(["names", "count", "hidden"]).catch("names"),
    ShowOwnPoints: z.boolean().nullish().transform(value => value ?? true),
    ResultsDetail: z.enum(["full", "totals"]).catch("full"),
    ShowLastAnswer: z.boolean(),
});
export type ResultsSettings = z.infer<typeof settingsSchema>;
export const VISIBILITY_KEYS = ["SolvesVisibility", "ShowOwnPoints", "ResultsDetail", "ShowLastAnswer"] as const;
export type ResultsVisibility = Pick<ResultsSettings, (typeof VISIBILITY_KEYS)[number]>;
// The form of the page saves all but what participants see: a field left out keeps its saved value on the server.
export type ResultsSettingsInput = Omit<ResultsSettings, "OpenedAt" | "Freeze" | "NoticeSentAt" | "NoticeRecipients" | (typeof VISIBILITY_KEYS)[number]>;

export function resultsSettingsInput(settings: ResultsSettings): ResultsSettingsInput {
    const {ScoreboardVisibility, FreezeEnabled, FreezeMinutes, FreezeStartMode, FreezeAt, FreezeEndMode = "at_finish", FreezeBannerText = "", FreezeBannerLevel = "warning", LiveFreeze, ChartEnabled, ChartTeams, RowsLimit} = settings;
    return {ScoreboardVisibility, FreezeEnabled, FreezeMinutes, FreezeStartMode, FreezeAt, FreezeEndMode, FreezeBannerText, FreezeBannerLevel, LiveFreeze, ChartEnabled, ChartTeams, RowsLimit};
}

// The server keeps the results settings, the opening and the notice on the event config: they share its version.
const CONFIG_PATHS = new Set(["results-settings", "results/opened", "results/notice"]);

async function manageRequest<T>(eventID: string, path: string, schema: z.ZodType<T>, method = "GET", payload?: unknown): Promise<T> {
    const send = (version: Record<string, string> = {}) => fetch(`${apiBase()}/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"}), ...version},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const response = !CONFIG_PATHS.has(path) ? await send() : method === "GET" ? await versionedRead(eventID, "config", send) : await versionedWrite(eventID, "config", send);
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}

// Moderator results: all teams (hidden and not admitted marked), always live.
export async function getModeratorResults(eventID: string): Promise<ModeratorResults> {
    return manageRequest(eventID, "results", moderatorResultsSchema);
}

export async function getResultsSettings(eventID: string): Promise<ResultsSettings> {
    return manageRequest(eventID, "results-settings", settingsSchema);
}

// The answer of a save must hold what was sent: a server that drops a field answers 200 all the same.
export class ResultsNotSavedError extends Error {
    constructor(readonly fields: string[]) {
        super(`results settings not saved: ${fields.join(", ")}`);
    }
}

const sameSetting = (sent: unknown, got: unknown) => sent === got
    // One moment, written another way.
    || typeof sent === "string" && typeof got === "string" && Date.parse(sent) === Date.parse(got) && /^\d{4}-\d\d-\d\dT/.test(sent);

export async function putResultsSettings(eventID: string, input: ResultsSettingsInput & Partial<ResultsVisibility>): Promise<ResultsSettings> {
    const saved = await manageRequest(eventID, "results-settings", settingsSchema, "PUT", input);
    const lost = (Object.keys(input) as (keyof typeof input)[]).filter(key => !sameSetting(input[key], saved[key]));
    if (lost.length) throw new ResultsNotSavedError(lost);
    return saved;
}

// “Reveal results” (opened) ends the freeze early; false restores it.
export async function setResultsOpened(eventID: string, opened: boolean): Promise<ResultsSettings> {
    return manageRequest(eventID, "results/opened", settingsSchema, "PUT", {Opened: opened});
}

// Sends «the results are published» to the participants, once per event.
export async function sendResultsNotice(eventID: string): Promise<ResultsSettings> {
    return manageRequest(eventID, "results/notice", settingsSchema, "POST");
}

export function downloadResultsCSV(eventID: string): Promise<void> {
    return downloadManageCSV(eventID, "results/export.csv", csvFileName("results"));
}
