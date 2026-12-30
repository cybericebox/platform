import {z} from "zod";
import {manageApiError, ManageLifecycleSchema} from "@/api/manage";
import {EventExerciseAttachmentSchema} from "@/api/manageChallenges";
import {requireApiOrigin} from "@/utils/origins";

const id = z.string().uuid();

// The server sends a time that was never set as Go's zero time (year 1) or null: both read as empty.
const stageTime = z.string().nullish().transform(value => !value || value.startsWith("0001-") ? "" : value);

// A stage with its own dates and computed state. First and Last describe its place in the order.
export const StageSchema = z.object({
    ID: id, Name: z.string(),
    // A part started by its button has no time until it is planned or started (empty).
    OpensAt: stageTime, ClosesAt: stageTime,
    // Start: 0 by the schedule, 1 by the button (the dates are then the plan, kept after the press).
    StartMode: z.number().int().nullish().transform(value => value ?? 0), StartedAt: z.string().nullish().transform(value => value ?? null),
    CountdownSeconds: z.number().int().nullish().transform(value => value ?? 0),
    LabRetentionMinutes: z.number().int().min(0).max(10080).nullish().transform(value => value ?? null),
    // The tasks of a closed part stay readable (no answers, no machines).
    KeepReadable: z.boolean().nullish().transform(value => value ?? true),
    State: z.enum(["upcoming", "open", "closed"]).catch("upcoming"),
    First: z.boolean().nullish().transform(value => value ?? false), Last: z.boolean().nullish().transform(value => value ?? false),
    // The lead the platform computes for the labs that open with this stage (0 when unknown): their deploy starts that long before OpensAt.
    DeployLeadMinutes: z.number().int().nullish().transform(value => value ?? 0),
    // The weight of the part in the overall rating of the event: 0 keeps it out.
    RatingWeight: z.number().int().min(0).max(100).nullish().transform(value => value ?? 1),
});
export type ManageStage = z.infer<typeof StageSchema>;
export type StageState = ManageStage["State"];
// ClosesAt null is a part with no end (the last one only).
export type StageCreateInput = {Name: string; OpensAt: string; ClosesAt: string | null; StartMode?: number; CountdownSeconds?: number};
export type StageUpdateInput = Partial<{Name: string; OpensAt: string; ClosesAt: string; NoEnd: boolean; StartMode: number; CountdownSeconds: number; LabRetentionMinutes: number | null; CloseNow: boolean; RatingWeight: number; ConfirmRating: boolean}>;

async function request<T>(eventID: string, path: string, schema: z.ZodType<T>, method = "GET", payload?: unknown): Promise<T> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}

export const getManageStages = (eventID: string) => request(eventID, "stages", z.array(StageSchema).nullish().transform(value => value ?? []));
export const createManageStage = (eventID: string, input: StageCreateInput) => request(eventID, "stages", StageSchema, "POST", input);
export const updateManageStage = (eventID: string, stageID: string, input: StageUpdateInput) => request(eventID, `stages/${encodeURIComponent(stageID)}`, StageSchema, "PUT", input);
export const deleteManageStage = (eventID: string, stageID: string) => request(eventID, `stages/${encodeURIComponent(stageID)}`, z.unknown(), "DELETE").then(() => undefined);
// The stage of an exercise set; null puts it back on the whole event. The answer is the set as the server now has it.
export const setExerciseStage = (eventID: string, attachmentID: string, stageID: string | null) => request(eventID, `exercises/${encodeURIComponent(attachmentID)}/stage`, EventExerciseAttachmentSchema, "PUT", {StageID: stageID});

// The whole time of the event in one save: a part with an ID stays as sent, one without is new, a missing one is
// deleted. A part keeps what is left out.
export type SchedulePartInput = {ID: string | null; Name: string; OpensAt: string; ClosesAt: string | null; StartMode: number; CountdownSeconds?: number; KeepReadable?: boolean};
export type ScheduleInput = {Version: string; JoinPolicy: number; PublishAt: string | null; WithdrawAt: string | null; Parts: SchedulePartInput[]};
const scheduleSchema = z.object({Version: z.string(), Lifecycle: ManageLifecycleSchema, Parts: z.array(StageSchema).nullish().transform(value => value ?? [])});
export type ManageSchedule = z.infer<typeof scheduleSchema>;
export const getManageSchedule = (eventID: string) => request(eventID, "schedule", scheduleSchema);
export const putManageSchedule = (eventID: string, input: ScheduleInput) => request(eventID, "schedule", scheduleSchema, "PUT", input);

// Who takes part in a part: Mode 0 everybody, 1 the chosen teams. ReasonCode: manual | took_part | all_of_part | top_of_rating.
export const StageTeamsSchema = z.object({
    Mode: z.number().int(), Count: z.number().int().nullish().transform(value => value ?? 0),
    Teams: z.array(z.object({TeamID: id, Name: z.string(), ReasonCode: z.string().nullish().transform(value => value ?? "manual")})).nullish().transform(value => value ?? []),
});
export type StageTeams = z.infer<typeof StageTeamsSchema>;
export const getStageTeams = (eventID: string, stageID: string) => request(eventID, `stages/${encodeURIComponent(stageID)}/teams`, StageTeamsSchema);
// Without Confirm the server refuses (409, ApiErrorCode.StageTeamsConfirm, context {teams, names}) a change that takes teams out of an open part.
export const setStageTeams = (eventID: string, stageID: string, input: {Mode: number; TeamIDs: string[]; Confirm?: boolean; ReasonCode?: string}) =>
    request(eventID, `stages/${encodeURIComponent(stageID)}/teams`, StageTeamsSchema, "PUT", {Note: "", Confirm: false, ...input});
// Who goes on from the rating: the first N places, or everybody from a minimal rating, of the whole event or of a part. Nothing
// is saved: the answer is a list to look at, the teams just outside the cut with an equal rating are only named.
const previewTeam = z.object({Place: z.number().int(), TeamID: id, Name: z.string(), Rating: z.number(), Points: z.number().int()});
export const RatingPreviewSchema = z.object({
    FromPartID: id.nullish().transform(value => value ?? null),
    Teams: z.array(previewTeam).nullish().transform(value => value ?? []),
    TiedAtBoundary: z.array(previewTeam).nullish().transform(value => value ?? []),
    Total: z.number().int().nullish().transform(value => value ?? 0),
    // The results are frozen for the participants: this list is as of now, not as of the freeze.
    ResultsFrozen: z.boolean().nullish().transform(value => value ?? false),
});
export type RatingPreview = z.infer<typeof RatingPreviewSchema>;
export type RatingPreviewTeam = RatingPreview["Teams"][number];
export const previewStageTeams = (eventID: string, stageID: string, input: {from: string; top?: number; minRating?: number; tookPart?: boolean}) => {
    const query = new URLSearchParams({from: input.from});
    if (input.top !== undefined) query.set("top", String(input.top));
    if (input.minRating !== undefined) query.set("min_rating", String(input.minRating));
    if (input.tookPart) query.set("took_part", "true");
    return request(eventID, `stages/${encodeURIComponent(stageID)}/teams/preview?${query}`, RatingPreviewSchema);
};
export const copyStageTeams = (eventID: string, stageID: string, input: {FromPartID: string; TookPartOnly: boolean; Confirm?: boolean}) =>
    request(eventID, `stages/${encodeURIComponent(stageID)}/teams/copy`, StageTeamsSchema, "POST", {Note: "", Confirm: false, ...input});
// Moves the end of the open part later for everybody (1..720 minutes); the answer is the run state, which the screen does not need.
export const extendStage = (eventID: string, stageID: string, minutes: number) => request(eventID, "run/extend", z.unknown(), "POST", {PartID: stageID, Minutes: minutes}).then(() => undefined);
