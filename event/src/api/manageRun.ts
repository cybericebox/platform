import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {requireApiOrigin} from "@/utils/origins";

// The run of the event for the organizer: GET /events/{id}/manage/run and its commands (handler/event/run.go of the
// event-parts branch). Every command answers with the new state.
const id = z.string().uuid();
const optionalTime = z.string().nullish().transform(value => value ?? null);

// What the button would give if it were pressed now: T0, and the end when the duration is kept or when the end time is kept.
export const RunPressSchema = z.object({
    T0: z.string(), EndKeepDuration: optionalTime, EndKeepEnd: optionalTime, ShiftSeconds: z.number().int().nullish().transform(value => value ?? 0),
});
export type RunPress = z.infer<typeof RunPressSchema>;

// waiting: by the button, not pressed; upcoming: by the schedule, not yet; countdown: pressed, T0 ahead; open; closed.
export const RUN_PHASES = ["waiting", "upcoming", "countdown", "open", "closed"] as const;
export type RunPhase = (typeof RUN_PHASES)[number];

export const RunPartSchema = z.object({
    // null: the event itself.
    PartID: id.nullish().transform(value => value ?? null),
    Name: z.string().nullish().transform(value => value ?? ""),
    Kind: z.number().int().nullish().transform(value => value ?? 0),
    StartMode: z.number().int().nullish().transform(value => value ?? 0),
    Phase: z.enum(RUN_PHASES).catch("upcoming"),
    StartAt: z.string(),
    EndAt: optionalTime, StartedAt: optionalTime, PlannedStartAt: optionalTime, PlannedEndAt: optionalTime,
    CountdownSeconds: z.number().int().nullish().transform(value => value ?? 10),
    Press: RunPressSchema.nullish().transform(value => value ?? null),
    CanCancel: z.boolean().nullish().transform(value => value ?? false),
});
export type RunPart = z.infer<typeof RunPartSchema>;

export const RunReadinessSchema = z.object({
    Ready: z.boolean().nullish().transform(value => value ?? true),
    UnpublishedTasks: z.number().int().nullish().transform(value => value ?? 0),
    UnpublishedTaskNames: z.array(z.string()).nullish().transform(value => value ?? []),
    StandsNotReady: z.number().int().nullish().transform(value => value ?? 0),
    Teams: z.array(z.string()).nullish().transform(value => value ?? []),
});
export type RunReadiness = z.infer<typeof RunReadinessSchema>;

export const RunStateSchema = z.object({
    // The clock of the database: the page counts by it.
    Now: z.string(),
    Event: RunPartSchema,
    Parts: z.array(RunPartSchema).nullish().transform(value => value ?? []),
    Readiness: RunReadinessSchema,
    // The laboratory has no room for the schedule of the event.
    ReservationConflict: z.boolean().nullish().transform(value => value ?? false),
});
export type RunState = z.infer<typeof RunStateSchema>;

// The reason of a failed machine is a code of a closed list; the texts are ours.
export const PULSE_REASONS = ["image_unavailable", "status_unavailable", "topology_unavailable", "bootstrap_failed", "deploy_failed", "lab_failed"] as const;
export type PulseReason = (typeof PULSE_REASONS)[number];

const list = <T extends z.ZodTypeAny>(item: T) => z.array(item).nullish().transform(value => value ?? []);

// GET /events/{id}/manage/run/pulse: what happens in the running event, one read for every organizer (the server shares it for 10 s).
export const RunPulseSchema = z.object({
    AsOf: z.string(),
    // Active: a sign of life in the last 30 minutes; Total: all counted teams.
    Teams: z.object({Active: z.number().int().nullish().transform(value => value ?? 0), Total: z.number().int().nullish().transform(value => value ?? 0)}),
    Solves: z.number().int().nullish().transform(value => value ?? 0),
    LastSolveAt: optionalTime,
    FailedStands: list(z.object({
        TeamID: id, TeamName: z.string().nullish().transform(value => value ?? ""), ChallengeID: id.nullish(), ChallengeName: z.string().nullish().transform(value => value ?? ""),
        ReasonCode: z.enum(PULSE_REASONS).catch("lab_failed"), Device: z.string().nullish().transform(value => value ?? ""),
    })),
    FailedStandsTotal: z.number().int().nullish().transform(value => value ?? 0),
    // Without the right to read answers the server sends no texts and AnswersAllowed is false.
    AnswersAllowed: z.boolean().nullish().transform(value => value ?? false),
    SameWrongAnswers: list(z.object({ChallengeID: id, Name: z.string().nullish().transform(value => value ?? ""), Answer: z.string(), Teams: z.number().int(), Attempts: z.number().int()})),
    Stuck: list(z.object({TeamID: id, Name: z.string().nullish().transform(value => value ?? ""), WrongAttempts: z.number().int().nullish().transform(value => value ?? 0), MinutesWithoutSolve: z.number().int().nullish().transform(value => value ?? 0), LastActivityAt: optionalTime})),
    StuckTotal: z.number().int().nullish().transform(value => value ?? 0),
    // The answers of forms that wait for a decision, by form (the most waiting first). Absent: the caller may not decide on forms.
    WaitingChecks: z.object({
        Count: z.number().int().nullish().transform(value => value ?? 0), OldestSince: optionalTime,
        Forms: list(z.object({FormID: id, Title: z.string().nullish().transform(value => value ?? ""), Count: z.number().int().nullish().transform(value => value ?? 0), Since: optionalTime})),
    }).nullish().transform(value => value ?? null),
    Unopened: list(z.object({ChallengeID: id, Name: z.string().nullish().transform(value => value ?? ""), OpenedForMinutes: z.number().int().nullish().transform(value => value ?? 0)})),
});
export type RunPulse = z.infer<typeof RunPulseSchema>;

export async function getRunPulse(eventID: string): Promise<RunPulse> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/run/pulse`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: RunPulseSchema}).parse(await response.json()).Data;
}

async function request(eventID: string, path: string, method = "GET", payload?: unknown): Promise<RunState> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: RunStateSchema}).parse(await response.json()).Data;
}

export const getRunState = (eventID: string) => request(eventID, "run");
// T0 = the database clock + the countdown. KeepEnd keeps the end time (the default keeps the duration); StartAnyway starts
// although machines or tasks are not ready.
export const pressRun = (eventID: string, input: {PartID?: string | null; KeepEnd?: boolean; StartAnyway?: boolean}) => request(eventID, "run/start", "POST", input);
// Only while more than a second is left before T0.
export const cancelRun = (eventID: string, input: {PartID?: string | null} = {}) => request(eventID, "run/start/cancel", "POST", input);
// The running event is over at once; nothing brings it back.
export const finishRun = (eventID: string) => request(eventID, "run/finish", "POST");
// The end moves later by Minutes (1..720).
export const extendRun = (eventID: string, input: {PartID?: string | null; Minutes: number}) => request(eventID, "run/extend", "POST", input);
