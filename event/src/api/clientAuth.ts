import {z} from "zod";
import {readOnce} from "@/utils/readOnce";
import {readApiErrorCode} from "@/api/apiErrors";
import {ownTeamSchema, type OwnTeam} from "@/types/ownTeam";
export type {OwnTeam} from "@/types/ownTeam";
import {apiOrigin, requireApiOrigin} from "@/utils/origins";
import {catalogAllowed} from "@/components/user-menus/accountLinks";

const meSchema = z.object({
    ID: z.string().uuid(),
    FirstName: z.string().nullish().transform(value => value ?? ""),
    LastName: z.string().nullish().transform(value => value ?? ""),
    Email: z.string().nullish().transform(value => value ?? ""),
    Picture: z.string().nullish().transform(value => value ?? ""),
    Role: z.string().nullish().transform(value => value ?? "user"),
    // Set for a session opened with an entry code: it works on this event's site only.
    EventOnly: z.string().nullish().transform(value => value ?? ""),
    ProfileUnfinished: z.boolean().nullish().transform(value => value ?? false),
});
export type CurrentUser = z.infer<typeof meSchema>;
// One participation action: allowed, or the reason code the server gives (see participationRules).
const capabilitySchema = z.object({Allowed: z.boolean().nullish().transform(value => value ?? false), Reason: z.string().nullish().transform(value => value ?? "")}).default({Allowed: false, Reason: ""});
// What the caller can do right now, computed by the server from the event's
// schedule, its settings and the caller's own state. The site renders it and
// never derives these rules from dates.
export const participationSchema = z.object({
    Phase: z.enum(["not_published", "published", "started", "finished", "withdrawn"]).catch("not_published"),
    RegistrationClosesAt: z.string().nullish().transform(value => value ?? null),
    Staff: z.boolean().nullish().transform(value => value ?? false),
    // Holds a management right of the event; absent from an older backend.
    Manager: z.boolean().optional(),
    RegistrationWindowOpen: z.boolean().nullish().transform(value => value ?? false), RosterOpen: z.boolean().nullish().transform(value => value ?? false),
    RegistrationReason: z.string().nullish().transform(value => value ?? ""), RosterReason: z.string().nullish().transform(value => value ?? ""),
    Register: capabilitySchema, CreateTeam: capabilitySchema, JoinTeam: capabilitySchema, LeaveTeam: capabilitySchema, ManageTeam: capabilitySchema, RemoveMember: capabilitySchema,
    DisbandTeam: capabilitySchema, FormTeam: capabilitySchema, TeamFormed: z.boolean().nullish().transform(value => value ?? false), TeamNeedsConfirmation: z.boolean().nullish().transform(value => value ?? false),
    EditAnswers: capabilitySchema, SeeTasks: capabilitySchema, Submit: capabilitySchema,
});
export type Participation = z.infer<typeof participationSchema>;
export const joinInfoSchema = z.object({
    Status: z.number().int(), Invited: z.boolean().nullish().transform(value => value ?? false),
    InvitedTeamName: z.string().nullish().transform(value => value ?? ""),
    InvitedTeamID: z.string().uuid().nullish().transform(value => value ?? null),
    TeamUnavailable: z.boolean().nullish().transform(value => value ?? false), InvitationExpired: z.boolean().nullish().transform(value => value ?? false),
    // The event is not published yet: the invitation starts working after publication.
    InvitationAwaitingPublication: z.boolean().nullish().transform(value => value ?? false),
    Participation: participationSchema.nullish().transform(value => value ?? null),
});
const joinSchema = joinInfoSchema;
export type JoinInfo = z.infer<typeof joinInfoSchema>;

export class ClientAuthError extends Error {
    constructor(readonly status: number, readonly requestId?: string, readonly code?: number) {
        super(`Event authentication request failed: ${status}`);
    }
}

function apiUrl(path: string): string {
    const api = requireApiOrigin();
    return `${api}/api${path}`;
}

async function readData<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
    if (!response.ok) throw new ClientAuthError(response.status, response.headers.get("X-Request-ID") ?? undefined);
    const body: unknown = await response.json();
    return z.object({Data: schema}).parse(body).Data;
}

// Browser requests are the only place the host-only api.<domain> cookie exists.
export async function getCurrentUser(): Promise<CurrentUser | null> {
    const response = await fetch(apiUrl("/auth/me"), {credentials: "include", cache: "no-store"});
    if (response.status === 401) return null;
    if (response.status === 403) throw new ClientAuthError(403, response.headers.get("X-Request-ID") ?? undefined, await readApiErrorCode(response));
    return readData(response, meSchema);
}

const exerciseAccessSchema = z.object({
    IsAdmin: z.boolean().nullish().transform(value => value ?? false),
    Events: z.array(z.unknown()).nullish(),
    HasModuleGrants: z.boolean().nullish().transform(value => value ?? false),
});

// GET /exercises/access: whether the exercise catalog opens for this user.
export async function getCatalogAccess(): Promise<boolean> {
    const response = await fetch(apiUrl("/exercises/access"), {credentials: "include", cache: "no-store"});
    return catalogAllowed(await readData(response, exerciseAccessSchema));
}

export function profilePictureUrl(picture: string): string | undefined {
    if (!picture) return undefined;
    if (picture.startsWith("/")) {
        return apiOrigin ? `${apiOrigin}${picture}` : undefined;
    }
    return /^https:\/\//.test(picture) ? picture : undefined;
}

// One answer serves the status, the invitation and the participation: asked at once, it is read once.
const readJoinInfo = readOnce(async url => readData(await fetch(url, {credentials: "include", cache: "no-store"}), joinSchema), true);

export async function getJoinStatus(): Promise<number> {
    return (await readJoinInfo(apiUrl("/events/self/join/info"))).Status;
}

export async function getInvitationInfo(): Promise<JoinInfo> {
    return readJoinInfo(apiUrl("/events/self/join/info"));
}

// The caller's participation block (null when the server did not send one).
export async function getParticipation(): Promise<Participation | null> {
    return (await readJoinInfo(apiUrl("/events/self/join/info"))).Participation;
}

export async function getOwnTeam(eventID: string): Promise<OwnTeam | null> {
    const response = await fetch(apiUrl(`/events/${encodeURIComponent(eventID)}/teams/mine`), {credentials: "include", cache: "no-store"});
    if (response.status === 404) return null;
    return readData(response, ownTeamSchema);
}
