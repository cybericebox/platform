import {moderatorsFlag, organisersNamed} from "@/utils/teamName";
import {z} from "zod";
import type {Showing} from "@/components/event/manage/exercises/showingModel";
import {attemptLimit} from "@/api/attemptLimit";
import {manageApiError} from "@/api/manage";
import {hintLevelSchema, placeholderSchema} from "@/api/participantChallenges";
import {requireApiOrigin} from "@/utils/origins";
import {list} from "@/api/wire";
import {readOnce} from "@/utils/readOnce";

const id = z.string().uuid();
// What a set of tasks reserves: the sum of its container devices in fixed blocks (the server's totals, never recomputed here); Min–Max over its variants (planning reserves the largest).
const resourcesSchema = z.object({Blocks: z.number().int().nullish().transform(value => value ?? 0), CPUMillicores: z.number().nullish().transform(value => value ?? 0), MemoryBytes: z.number().nullish().transform(value => value ?? 0), Devices: z.number().int().nullish().transform(value => value ?? 0)});
const taskResourcesSchema = z.object({Min: resourcesSchema, Max: resourcesSchema});
const amountSchema = z.object({Blocks: z.number().int().nullish().transform(value => value ?? 0), CPUMillicores: z.number().nullish().transform(value => value ?? 0), MemoryBytes: z.number().nullish().transform(value => value ?? 0)});
// What the event reserves: per team the tasks' devices plus the lab group's own pods (VPN, gateway) as a separate line.
const resourcePlanSchema = z.object({
    Tasks: z.array(z.object({
        EventExerciseID: id, ExerciseID: id, ExerciseName: z.string(), Range: taskResourcesSchema, Reserved: resourcesSchema,
        ResourceHeavy: z.boolean().nullish().transform(value => value ?? false), InternetLab: z.boolean().nullish().transform(value => value ?? false), NoAgentFits: z.boolean().nullish().transform(value => value ?? false),
    })).nullish().transform(value => value ?? []),
    TeamTasks: resourcesSchema,
    // Known is false while no laboratory has reported the pods' sizing; TooLarge: the team size or internet labs exceed what a laboratory sizes for.
    Group: z.object({MaxUsers: z.number().int().nullish().transform(value => value ?? 0), InternetLabs: z.number().int().nullish().transform(value => value ?? 0), VPN: amountSchema, Gateway: amountSchema, Known: z.boolean().nullish().transform(value => value ?? false), TooLarge: z.boolean().nullish().transform(value => value ?? false)}),
    PerTeam: resourcesSchema, Teams: z.number().int().nullish().transform(value => value ?? 1), TeamsBasis: z.enum(["max_teams", "current"]).catch("current"),
    Total: resourcesSchema, NoAgentFits: z.boolean().nullish().transform(value => value ?? false),
});
const scoringOverrideSchema = z.object({
    Mode: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    MinPercent: z.number().int(), FloorAtPercent: z.number().int(),
});
const forkSchema = z.object({
    SourceExerciseID: id, SourceExerciseName: z.string(),
    SourceVersionID: id.nullable(), SourceVersionNumber: z.number().int(),
    SourceLatestVersionID: id.nullable(), SourceLatestVersionNumber: z.number().int(),
    SourceUpdateAvailable: z.boolean(),
});
// Status: 0 active, 1 superseded (legacy revisions), 2 detached.
const attachmentSchema = z.object({
    ID: id, ExerciseID: id, ExerciseName: z.string(), ExerciseVersionID: id, VariantMode: z.number().int(),
    FixedVariantIndex: z.number().int().nullable(), Revision: z.number().int(),
    // Who connected the module. AccessLost: they may no longer use it; it keeps working in the event.
    AttachedByName: z.string().nullish().transform(value => value ?? ""),
    AccessLost: z.boolean().nullish().transform(value => value ?? false),
    // The legend of the module (a rich-text document) of the pinned version.
    Narrative: z.object({Story: z.unknown()}).nullish(),
    // The module's picture, the one its participants see: the drawn cover, and the uploaded file when the reader may open it.
    Cover: z.object({Objects: z.array(z.string()).nullish(), Seed: z.string().nullish()}).nullish(),
    CoverURL: z.string().nullish().transform(value => value ? (value.startsWith("/") ? `${requireApiOrigin()}${value}` : value) : null),
    Status: z.number().int(), ReplacesID: id.nullish().transform(value => value ?? null),
    SupersededAt: z.string().nullish().transform(value => value ?? null),
    DetachedAt: z.string().nullish().transform(value => value ?? null), CreatedAt: z.string(),
    // The stage the set belongs to; null lives for the whole event.
    StageID: id.nullish().transform(value => value ?? null),
    // When the module shows: OpenMode 0 at the start, 1 at OpenAt, 2 by the button (OpenedAt: the press), 3 after the
    // start, 4 not chosen (it never shows).
    OpenMode: z.number().int().nullish().transform(value => value ?? 0),
    OpenAt: z.string().nullish().transform(value => value ?? null),
    OpenedAt: z.string().nullish().transform(value => value ?? null),
    // When the module shows as it counts now; null: not known.
    ShownAt: z.string().nullish().transform(value => value ?? null),
    // The rest of the place of the big task: its order on the participant list, its closing time and what it comes after.
    SortOrder: z.number().int().optional(),
    CloseAt: z.string().nullable().optional(),
    OpenAfterSeconds: z.number().int().nullable().optional(),
    CloseAfterSeconds: z.number().int().nullable().optional(),
    After: z.array(id).nullable().optional(),
    Scope: z.enum(["catalog", "event"]).catch("catalog"),
    // Catalog version ordinal: the “version N” label (Revision is the event's own counter).
    VersionNumber: z.number().int().nullish().transform(value => value ?? 0),
    LatestVersionID: id.nullish().transform(value => value ?? null),
    LatestVersionNumber: z.number().int().nullish().transform(value => value ?? 0),
    UpdateAvailable: z.boolean().nullish().transform(value => value ?? false),
    Fork: forkSchema.nullish().transform(value => value ?? null),
    Infrastructure: z.boolean().nullish().transform(value => value ?? false),
    VariantCount: z.number().int().nullish().transform(value => value ?? 1),
    ChallengeCount: z.number().int().nullish().transform(value => value ?? 0),
    PublishedCount: z.number().int().nullish().transform(value => value ?? 0),
    HasAttempts: z.boolean().nullish().transform(value => value ?? false),
    ResourceHeavy: z.boolean().nullish().transform(value => value ?? false),
    Resources: taskResourcesSchema.nullish().transform(value => value ?? null),
    // No laboratory that is used can run this set.
    NoAgentFits: z.boolean().nullish().transform(value => value ?? false),
    // Two teams may get the same flag: the smallest flag pool (Flags) against the teams that draw from it
    // (Teams: the team limit, or the teams that exist now with the moderators team) and why (Reason). null: they cannot.
    FlagsRepeat: z.object({Flags: z.number().int(), Teams: z.number().int(), Reason: z.enum(["limit", "teams", "repeated"]).catch("limit")}).nullable().default(null),
    // The PINNED version: mean difficulty (null: none), subtask count (null: no variant), subtask names.
    AvgDifficulty: z.number().nullish().transform(value => value ?? null),
    TaskCount: z.number().int().nullish().transform(value => value ?? null),
    TaskNames: z.array(z.string()).nullish().transform(value => value ?? []),
    // The exercise's categories (catalog tags).
    Tags: z.array(z.string()).nullish().transform(value => value ?? []),
});
// Cost is the event's price (0 until set); Overridden says a price is set.
const challengeHintSchema = z.object({ID: id, Text: z.string(), Level: hintLevelSchema.default("nudge"), Cost: z.number().int(), Overridden: z.boolean()});
const challengeSchema = z.object({
    ID: id, TaskID: id, PrerequisiteIDs: z.array(id).nullable().transform(value => value ?? []),
    Order: z.number().int(),
    // What the task is worth (the most of it in dynamic scoring); PointsManual: set by hand, the points table leaves it.
    Points: z.number().int(), PointsManual: z.boolean(), ScoringOverride: scoringOverrideSchema.nullable(), HintsEnabled: z.boolean(), Published: z.boolean(),
    // The task's own limit of wrong flag submissions per team; null = the event's value.
    MaxFlagAttempts: attemptLimit,
    Snapshot: z.object({name: z.string(), description: z.unknown().optional(), difficulty: z.string().optional(),
        // How the task is answered: theory is only read, a task without an answer block is a flag.
        kind: z.string().optional(), answer: z.object({type: z.string(), options: list(z.object({text: z.string()})), left: list(z.object({text: z.string()})), right: list(z.object({text: z.string()}))}).nullish(),
        placeholders: z.array(placeholderSchema).nullish().transform(value => value ?? [])}),
    Hints: z.array(challengeHintSchema).nullish().transform(value => value ?? []),
});
const catalogChoiceSchema = z.object({
    ID: id, Name: z.string(), Description: z.string(), PublishedVersionID: id,
    Tags: z.array(z.string()).nullish().transform(value => value ?? []),
    Scope: z.enum(["catalog", "event"]).catch("catalog"),
    Infrastructure: z.boolean().nullish().transform(value => value ?? false),
    Attached: z.boolean().nullish().transform(value => value ?? false),
    ResourceHeavy: z.boolean().nullish().transform(value => value ?? false),
    Resources: taskResourcesSchema.nullish().transform(value => value ?? null),
    // The published version's first variant: mean difficulty (null: none), subtask count (null: no variant), names.
    AvgDifficulty: z.number().nullish().transform(value => value ?? null),
    TaskCount: z.number().int().nullish().transform(value => value ?? null),
    TaskNames: z.array(z.string()).nullish().transform(value => value ?? []),
    // The mark of the set (by its published version) and, for an unmarked one, the subtasks not answered by a flag.
    Suitability: z.string().nullish().transform(value => value ?? ""),
    WithoutFlag: z.number().int().nullish().transform(value => value ?? 0),
    StateTask: z.string().nullish().transform(value => value ?? ""),
    // The same on every row: how many exercises match the filters (the list stops at 100) and how many the event may attach at all.
    MatchedCount: z.number().int().nullish().transform(value => value ?? null),
    AvailableCount: z.number().int().nullish().transform(value => value ?? null),
    // Where the module was already shown: how many other events, when the latest of them started, and the names of
    // those the caller is in the team of (the server names no other).
    ShownCount: z.number().int().nullish().transform(value => value ?? 0),
    LastShownAt: z.string().nullish().transform(value => value ?? null),
    ShownEventNames: z.array(z.string()).nullish().transform(value => value ?? []),
});
const catalogTagSchema = z.object({Tag: z.string(), ExerciseCount: z.number().int()});
const catalogPreviewSchema = z.object({
    ID: id, Name: z.string(), Description: z.string(), VersionID: id, VariantCount: z.number().int(), Variant: z.number().int().nullish().transform(value => value ?? 0),
    Tasks: list(z.object({Name: z.string(), Difficulty: z.string(), HintCount: z.number().int().nullish().transform(value => value ?? 0)})),
});
const hintUnlockSchema = z.object({
    Moderators: moderatorsFlag, TeamID: id, TeamName: z.string(), EventChallengeID: id, ChallengeName: z.string(), HintID: id,
    HintIndex: z.number().int(), UnlockedBy: id.nullable(), UnlockedByName: z.string(), UnlockedAt: z.string(), Cost: z.number().int(),
}).transform(organisersNamed("TeamName"));

export type EventExerciseAttachment = z.infer<typeof attachmentSchema>;
export type EventBoardChallenge = z.infer<typeof challengeSchema>;
export type EventChallengeHint = z.infer<typeof challengeHintSchema>;
export type PublishedExerciseChoice = z.infer<typeof catalogChoiceSchema>;
export type CatalogTag = z.infer<typeof catalogTagSchema>;
export type PublishedExercisePreview = z.infer<typeof catalogPreviewSchema>;
export type ChallengeScoringOverride = z.infer<typeof scoringOverrideSchema>;
export type HintUnlock = z.infer<typeof hintUnlockSchema>;
export type Resources = z.infer<typeof resourcesSchema>;
export type ResourceAmount = z.infer<typeof amountSchema>;
export type TaskResources = z.infer<typeof taskResourcesSchema>;
export type ResourcePlan = z.infer<typeof resourcePlanSchema>;
export type InfrastructureFilter = "all" | "yes" | "no";
export type HintCostInput = {HintID: string; Cost: number | null};
export {attachmentSchema as EventExerciseAttachmentSchema, catalogChoiceSchema as PublishedExerciseChoiceSchema, hintUnlockSchema as HintUnlockSchema};

async function request<T>(eventID: string, path: string, schema: z.ZodType<T>, method = "GET", payload?: unknown, signal?: AbortSignal): Promise<T> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method, credentials: "include", cache: "no-store", signal,
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}

// What the “Add from catalog” list is narrowed by; every part is optional and they combine.
export type CatalogFilter = {
    search?: string; infrastructure?: InfrastructureFilter; tags?: string[];
    // Rounded average difficulty levels; "none" = a set without one.
    difficulties?: CatalogDifficulty[];
    attached?: AttachedFilter;
    suitability?: SuitabilityFilter;
};
export type SuitabilityFilter = "all" | "competition" | "not_for_events";
export type CatalogDifficulty = "elementary" | "easy" | "medium" | "hard" | "expert" | "none";
export type AttachedFilter = "all" | "no" | "yes";

const catalogQuery = ({search = "", infrastructure = "all", tags = [], difficulties = [], attached = "all", suitability = "all"}: CatalogFilter) => {
    const query = new URLSearchParams({search});
    if (infrastructure !== "all") query.set("infrastructure", infrastructure);
    // Repeated `tags` / `difficulty`: the server keeps exercises with any of them.
    for (const tag of tags) query.append("tags", tag);
    for (const difficulty of difficulties) query.append("difficulty", difficulty);
    if (attached !== "all") query.set("attached", attached);
    if (suitability !== "all") query.set("suitability", suitability);
    return query.toString();
};

// Group overhead of the event plan: the VPN and the gateway pods of one team's lab group.
export const getEventResourcePlan = (eventID: string) => request(eventID, "resource-plan", resourcePlanSchema);
// The big tasks with the version of their order (the ETag of the list), which the order write sends back in If-Match.
export type EventExerciseOrder = {Items: EventExerciseAttachment[]; Version: string};

// The list of the attached tasks and its version: the list and the order read it, so asked together it is read once.
const readExercises = readOnce(async url => {
    const response = await fetch(url, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await manageApiError(response);
    return {Items: z.object({Data: list(attachmentSchema)}).parse(await response.json()).Data, Version: response.headers.get("ETag") ?? ""};
});

export async function getEventExerciseOrder(eventID: string): Promise<EventExerciseOrder> {
    return readExercises(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/exercises`);
}

// Every attached big task in its new order, in one write. 409: the tasks or their order changed since the list was read.
export async function putEventExerciseOrder(eventID: string, ids: string[], version: string): Promise<string> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/exercises/order`, {
        method: "PUT", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json", ...(version ? {"If-Match": version} : {})},
        body: JSON.stringify({IDs: ids}),
    });
    if (!response.ok) throw await manageApiError(response);
    return response.headers.get("ETag") ?? "";
}
export const getEventExerciseAttachments = async (eventID: string) => (await getEventExerciseOrder(eventID)).Items;
// The button of a big task: opens it for its teams once; nothing takes it back. A second press returns the same moment.
export const openEventExercise = (eventID: string, attachmentID: string) => request(eventID, `exercises/${attachmentID}/open`, z.object({OpenedAt: z.string().nullish().transform(value => value ?? null)}), "POST");
export const getEventBoardChallenges = (eventID: string, attachmentID: string) => request(eventID, `exercises/${attachmentID}/challenges`, list(challengeSchema));
// The boards of all modules of the event in one read (those replaced by another are left out).
export const getEventTaskBoards = (eventID: string) => request(eventID, "task-boards", list(z.object({EventExerciseID: z.string(), Challenges: list(challengeSchema)})));
// Own event exercises first, then the catalog ones available to the event; tags match any.
export const getPublishedExerciseChoices = (eventID: string, filter: CatalogFilter = {}, signal?: AbortSignal) => request(eventID, `exercise-catalog?${catalogQuery(filter)}`, list(catalogChoiceSchema), "GET", undefined, signal);
// Tags of the exercises this event may attach, most used first; an empty prefix returns the most used.
export const getPublishedExerciseTags = (eventID: string, prefix: string, limit = 50) => request(eventID, `exercise-catalog/tags?${new URLSearchParams({prefix, limit: String(limit)})}`, z.array(catalogTagSchema).nullish().transform(value => value ?? []));
export const getPublishedExercisePreview = (eventID: string, versionID: string, variant = 0) => request(eventID, `exercise-catalog/${encodeURIComponent(versionID)}?variant=${variant}`, catalogPreviewSchema);
// The tasks of one variant as a participant reads them, open to who may open the module in the catalogue (403 else).
// No answers, flags, checks or hints.
const words = z.array(z.string()).nullish().transform(value => value ?? []);
const moduleReadingSchema = z.object({
    VariantCount: z.number().int(),
    Tasks: list(z.object({
        ID: id, Name: z.string(), Description: z.unknown().optional(), Texts: z.array(z.unknown()).nullish().transform(value => value ?? []),
        Placeholders: z.array(placeholderSchema).nullish().transform(value => value ?? []), Options: words, Left: words, Right: words, Files: words,
    })),
});
export type ModuleReading = z.infer<typeof moduleReadingSchema>;
export async function getModuleReading(exerciseID: string, versionID: string, variant = 0): Promise<ModuleReading> {
    const response = await fetch(`${requireApiOrigin()}/api/exercises/${encodeURIComponent(exerciseID)}/versions/${encodeURIComponent(versionID)}/reading?variant=${variant}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: moduleReadingSchema}).parse(await response.json()).Data;
}
export const attachEventExercise = (eventID: string, versionID: string, variantMode: 0 | 1, fixedVariantIndex: number | null) => request(eventID, "exercises", attachmentSchema, "POST", {ExerciseVersionID: versionID, VariantMode: variantMode, FixedVariantIndex: fixedVariantIndex});
// “Reload”: the latest published version; event settings carry over (409 1809 when a removed task has attempts).
// While the set's stage runs the server answers 409 1813 with the affected teams; recreateStands=true confirms recreating their stands.
export const updateEventExercise = (eventID: string, attachmentID: string, versionID?: string, recreateStands = false) => request(eventID, `exercises/${attachmentID}/update`, attachmentSchema, "POST", {...(versionID ? {ExerciseVersionID: versionID} : {}), ...(recreateStands ? {RecreateStands: true} : {})});
// “Customize for this event”: the attachment switches to the event's own copy.
export const forkEventExercise = (eventID: string, attachmentID: string, recreateStands = false) => request(eventID, `exercises/${attachmentID}/fork`, attachmentSchema, "POST", recreateStands ? {RecreateStands: true} : undefined);
// “Restore the original”: back to the catalog version the copy was made from.
export const revertEventExercise = (eventID: string, attachmentID: string, recreateStands = false) => request(eventID, `exercises/${attachmentID}/revert`, attachmentSchema, "POST", recreateStands ? {RecreateStands: true} : undefined);
// With attempts the server wants confirm=true (409 1810) and keeps the attachment as detached.
// Bulk actions on 1..200 of the event's sets: each set goes through the single action's rules; one failure never stops the
// others. Every set answers Changed, or the code and message a single action would have answered.
const bulkResultSchema = z.object({
    Changed: z.number().int(), Skipped: z.number().int(),
    Results: list(z.object({ID: id, Changed: z.boolean(), Code: z.number().int().optional(), Message: z.string().optional()})),
});
export type BulkExerciseResult = z.infer<typeof bulkResultSchema>;
// One “show” setting for one or several modules, in one operation.
export const setModulesShowing = (eventID: string, ids: string[], showing: Showing) => request(eventID, "exercises/bulk/showing", z.unknown(), "PUT", {ExerciseIDs: ids, ...showing}).then(() => undefined);
export const bulkSetEventExerciseScoring = (eventID: string, ids: string[], override: ChallengeScoringOverride | null) => request(eventID, "exercises/bulk/scoring", bulkResultSchema, "PUT", {ExerciseIDs: ids, Override: override});
export const bulkDetachEventExercises = (eventID: string, ids: string[], confirm: boolean) => request(eventID, "exercises/bulk/detach", bulkResultSchema, "POST", {ExerciseIDs: ids, Confirm: confirm});
export const detachEventExercise = (eventID: string, attachmentID: string, confirm = false) => request(eventID, `exercises/${attachmentID}${confirm ? "?confirm=true" : ""}`, z.unknown(), "DELETE").then(() => undefined);
export const updateEventBoardChallenge = (eventID: string, attachmentID: string, challengeID: string, input: {Points: number; HintsEnabled: boolean; MaxFlagAttempts?: number | null; PointsFromTable?: boolean}) => request(eventID, `exercises/${attachmentID}/challenges/${challengeID}`, challengeSchema, "PUT", input);
export const updateEventChallengeScoring = (eventID: string, attachmentID: string, challengeID: string, override: ChallengeScoringOverride | null) => request(eventID, `exercises/${attachmentID}/challenges/scoring`, z.object({updated: z.number().int()}), "PUT", {ChallengeIDs: [challengeID], Override: override});
// Cost null clears the event's price (the hint becomes free).
// «This task is wrong»: a note of an organiser that changes nothing for participants.
const taskMarkSchema = z.object({ChallengeID: z.string(), Comment: z.string(), MarkedAt: z.string()});
export type TaskWrongMark = z.infer<typeof taskMarkSchema>;
export const TASK_MARK_COMMENT_MAX = 500;
export const listTaskWrongMarks = (eventID: string) => request(eventID, "task-marks", z.array(taskMarkSchema));
export const markTaskWrong = (eventID: string, attachmentID: string, challengeID: string, comment: string) =>
    request(eventID, `exercises/${attachmentID}/challenges/${challengeID}/wrong-mark`, taskMarkSchema, "PUT", {Comment: comment});
export const unmarkTaskWrong = (eventID: string, attachmentID: string, challengeID: string) =>
    request(eventID, `exercises/${attachmentID}/challenges/${challengeID}/wrong-mark`, z.unknown(), "DELETE");

export const updateEventChallengeHintCosts = (eventID: string, attachmentID: string, challengeID: string, costs: HintCostInput[]) => request(eventID, `exercises/${attachmentID}/challenges/${challengeID}/hints`, challengeSchema, "PUT", {Costs: costs});
const hintUnlockPageSchema = z.object({Items: z.array(hintUnlockSchema).nullable().transform(value => value ?? []), Total: z.number().int(), NextCursor: z.string().optional()});
// One page of the log: the server searches, filters and sorts it. A cursor belongs to the sort it was given for.
// From is inclusive and to exclusive, both moments (RFC 3339).
export type HintUnlocksRequest = {pageSize: number; cursor?: string | null; sortBy: string; sortDir: "asc" | "desc"; search?: string; teamID?: string | null; participantID?: string | null; challengeID?: string | null; from?: string; to?: string};
export function getHintUnlocksPage(eventID: string, {pageSize, cursor, sortBy, sortDir, search, teamID, participantID, challengeID, from, to}: HintUnlocksRequest) {
    const params = new URLSearchParams({pageSize: String(pageSize), sortBy, sortDir});
    for (const [name, value] of Object.entries({cursor, q: search, teamId: teamID, participantId: participantID, challengeId: challengeID, from, to})) if (value) params.set(name, value);
    return request(eventID, `hint-unlocks?${params}`, hintUnlockPageSchema);
}

// What the organisers are warned about: modules that never show and a running event without a visible module.
const moduleShowingSchema = z.object({
    Modules: z.number().int(), Unscheduled: z.array(id), Started: z.boolean(), Finished: z.boolean(), Visible: z.number().int(),
    NextShowAt: z.string().nullable(), AwaitingButton: z.boolean(),
    // The first part, running or opening within a day, at whose start participants see no task.
    Empty: z.object({
        PartID: id.nullable(), PartName: z.string(), Since: z.string(),
        Reason: z.enum(["no_modules", "not_chosen", "later", "by_button", "hidden"]),
        OpensAt: z.string().nullable(), ModuleIDs: z.array(id),
    }).nullish(),
});
export type ModuleShowing = z.infer<typeof moduleShowingSchema>;
export const getModuleShowing = (eventID: string) => request(eventID, "showing", moduleShowingSchema);
// The one switch of hints: Enabled of the WithHints tasks show them.
const hintsSwitchSchema = z.object({WithHints: z.number().int(), Enabled: z.number().int()});
export type HintsSwitch = z.infer<typeof hintsSwitchSchema>;
export const getEventHints = (eventID: string) => request(eventID, "hints", hintsSwitchSchema);
export const setEventHints = (eventID: string, enabled: boolean) => request(eventID, "hints", hintsSwitchSchema, "PUT", {Enabled: enabled});
