import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {requireApiOrigin} from "@/utils/origins";

// The run of the event for the organizer: where it stands, the countdown, the end and what is not ready.
// Typed against the design of parts of an event (routes run/start, run/start/cancel, run/extend and the extension of one
// team); the state read (GET run) and its readiness block are the page's own need and are named here until the server has them.
const id = z.string().uuid();
const optionalTime = z.string().nullish().transform(value => value ?? null);

export const RunIssueSchema = z.object({Kind: z.string(), Count: z.number().int().default(0), Items: z.array(z.string()).nullish().transform(value => value ?? [])});
export const RunStateSchema = z.object({
    // The clocks count against the server's time.
    ServerNow: z.string(),
    // before: not pressed (or waiting for its time); countdown: pressed, T0 ahead; running; over.
    Phase: z.enum(["before", "countdown", "running", "over"]).catch("before"),
    StartMode: z.enum(["schedule", "button"]).catch("schedule"),
    PlannedStartAt: optionalTime,
    // T0: the real start (in the future during the countdown).
    StartsAt: optionalTime,
    EndsAt: optionalTime,
    CountdownSeconds: z.number().int().default(10),
    ReadyBy: optionalTime,
    // Another part follows the running one: an extension may shift it.
    HasFollowingParts: z.boolean().default(false),
    Part: z.object({ID: id, Name: z.string()}).nullish().transform(value => value ?? null),
    Readiness: z.object({Issues: z.array(RunIssueSchema).nullish().transform(value => value ?? [])}).nullish().transform(value => value ?? {Issues: []}),
    // What the button opens: a name, a detail and its window, as the organizer wrote them.
    Opens: z.array(z.object({Name: z.string(), Detail: z.string().default(""), Window: z.string().default("")})).nullish().transform(value => value ?? []),
});
export type RunState = z.infer<typeof RunStateSchema>;
export type RunIssue = z.infer<typeof RunIssueSchema>;

const StartedSchema = z.object({StartedAt: z.string(), ServerNow: z.string()});
export type RunStarted = z.infer<typeof StartedSchema>;

async function request<T>(eventID: string, path: string, schema: z.ZodType<T>, method = "GET", payload?: unknown): Promise<T> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}

export const getRunState = (eventID: string) => request(eventID, "run", RunStateSchema);
// Press: T0 = now + the countdown. A second press while T0 is set returns the same T0.
export const startRun = (eventID: string, input: {PartID?: string; ShiftFollowing?: boolean} = {}) => request(eventID, "run/start", StartedSchema, "POST", input);
// Only before T0: the plan comes back.
export const cancelRunStart = (eventID: string) => request(eventID, "run/start/cancel", z.unknown(), "POST", {}).then(() => undefined);
// The end of the part (or of the event) moves by Minutes (1..720); ShiftFollowing moves the parts after it.
export const extendRun = (eventID: string, input: {PartID?: string; Minutes: number; ShiftFollowing?: boolean}) => request(eventID, "run/extend", z.unknown(), "POST", input).then(() => undefined);
// More time for one team: its own end of the part, never later than the next part's opening or the stand teardown.
export const setTeamExtension = (eventID: string, teamID: string, input: {PartID?: string; Until: string; Reason: string}) => request(eventID, `teams/${encodeURIComponent(teamID)}/extension`, z.unknown(), "PUT", input).then(() => undefined);
export const clearTeamExtension = (eventID: string, teamID: string) => request(eventID, `teams/${encodeURIComponent(teamID)}/extension`, z.unknown(), "DELETE").then(() => undefined);
