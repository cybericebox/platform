import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {confirmable} from "@/api/stepUp";
import {requireApiOrigin} from "@/utils/origins";

// The staff of an event: who holds which role, until when, personally or through a group, and the invitations that wait.
// /api/events/{id}/manage/staff. A change needs a step-up (the call asks for it through manageApiError like the others).
const id = z.string().uuid();
const nullableID = id.nullish().transform(value => value ?? null);
const nullableTime = z.string().nullish().transform(value => value ?? null);
const text = z.string().nullish().transform(value => value ?? "");

export const STAFF_ROLES = ["event_manager", "event_moderator", "event_observer", "event_task_author", "event_analyst", "event_jury", "event_content", "event_teams", "event_lab_operator", "event_communications"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number] | "event_owner";
// The roles of the old model have no end date yet: the server refuses one.
export const ROLES_WITHOUT_END: readonly string[] = ["event_moderator", "event_observer"];

export const staffItemSchema = z.object({
    ID: id, Kind: z.enum(["person", "group", "invitation"]).catch("person"),
    UserID: nullableID, Email: text, FirstName: text, LastName: text, GroupID: nullableID, GroupName: text,
    Role: z.string(), Until: nullableTime, GrantedAt: z.string(), Expired: z.boolean().catch(false),
    // An invitation: the address has not signed in yet; Mailed says the letter went out.
    Pending: z.boolean().catch(false), Mailed: z.boolean().catch(false), ValidUntil: nullableTime,
    // now: the role already acts; later: it is stored and acts when the platform's key check decides.
    Effect: z.enum(["now", "later"]).catch("later"),
    Removable: z.boolean().catch(false), ChangeUntil: z.boolean().catch(false), Self: z.boolean().catch(false),
});
export type StaffItem = z.infer<typeof staffItemSchema>;

const roleSchema = z.object({Role: z.string(), Grantable: z.boolean().catch(false), Effect: z.enum(["now", "later"]).catch("later")});
export const staffListSchema = z.object({
    Mode: z.string().catch("gate"),
    // The event has a live jury, so only its holders decide the cases of fair play.
    JuryDecides: z.boolean().catch(false),
    CanChange: z.boolean().catch(false),
    // The caller may pass the role of the head on.
    CanTransferHead: z.boolean().catch(false),
    // The caller holds the right to give roles, and it waits for a second factor.
    NeedsSecondFactor: z.boolean().catch(false),
    Roles: z.array(roleSchema).nullish().transform(value => value ?? []),
    Items: z.array(staffItemSchema).nullish().transform(value => value ?? []),
});
export type StaffList = z.infer<typeof staffListSchema>;

// The full codes of the server (staff errors: object 41, accessGroup 39): the UI matches the last four digits.
export const staffError = {notFound: 4101, ownerProtected: 4102, ownAccess: 4103, untilUnsupported: 4104, emailInvalid: 4105, roleNotOffered: 4106, throughGroup: 4107, alreadyHead: 4112, reasonTooLong: 4114, tooMany: 4110, tooSoon: 4111, notHeld: 3907, participant: 3912, expiryInvalid: 3913} as const;

async function call<T>(eventID: string, path: string, schema: z.ZodType<T>, method: "GET" | "POST" | "PATCH" | "DELETE" = "GET", payload?: unknown): Promise<T> {
    const response = await confirmable(() => fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/staff${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    }));
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json().catch(() => ({Data: null}))).Data;
}
const anything = z.unknown();

export type PassHeadInput = {Email: string};
// Pending: the address has no account yet, an invitation waits and the current owner stays.
export async function passHead(eventID: string, input: PassHeadInput): Promise<{Pending: boolean}> {
    const response = await confirmable(() => fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/head`, {
        method: "PUT", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json"},
        body: JSON.stringify({...input, Reason: ""}),
    }));
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: z.object({Pending: z.boolean().catch(false)})}).parse(await response.json()).Data;
}

export const getStaff = (eventID: string) => call(eventID, "", staffListSchema);
// An account chosen from the search, or an address: never both.
export type AddStaffInput = ({Email: string} | {UserID: string}) & {Role: string; Until: string | null};
// The answer is the same for an address with an account and for one without: nothing of it is shown.
export const addStaff = (eventID: string, input: AddStaffInput) => call(eventID, "", anything, "POST", input).then(() => undefined);
export const changeStaffUntil = (eventID: string, staffID: string, until: string | null) => call(eventID, `/${encodeURIComponent(staffID)}`, anything, "PATCH", {Until: until}).then(() => undefined);
export const removeStaff = (eventID: string, staffID: string) => call(eventID, `/${encodeURIComponent(staffID)}`, anything, "DELETE").then(() => undefined);
