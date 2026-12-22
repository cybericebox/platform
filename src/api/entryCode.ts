import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {readApiErrorCode, readRetryAfter} from "@/api/apiErrors";
import {requireApiOrigin} from "@/utils/origins";

// Sign-in with a code an organizer gives to one person: the code, the step of an unfinished account and the
// organizer's side of it.
export class EntryCodeError extends Error {
    constructor(readonly status: number, readonly code?: number, readonly retryAfter?: number) { super(`Entry code request failed: ${status}`); }
}

const self = (path: string) => `${requireApiOrigin()}/api/events/self/${path}`;
const manage = (eventID: string, path: string) => `${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/${path}`;
const refused = async (response: Response) => new EntryCodeError(response.status, await readApiErrorCode(response), readRetryAfter(response));
const data = async <T>(response: Response, schema: z.ZodType<T>): Promise<T> => z.object({Data: schema}).parse(await response.json()).Data;

const enabledSchema = z.object({Enabled: z.boolean()});

// Whether this event site signs people in with a code. An event the public cannot see has no such thing.
export async function getSignInCodeEnabled(): Promise<boolean> {
    const response = await fetch(self("sign-in-code"), {credentials: "include", cache: "no-store"});
    if (response.status === 404) return false;
    if (!response.ok) throw await refused(response);
    return (await data(response, enabledSchema)).Enabled;
}

export async function signInByCode(code: string): Promise<void> {
    const response = await fetch(self("sign-in-code"), {
        method: "POST", credentials: "include", cache: "no-store",
        headers: {"Content-Type": "application/json"}, body: JSON.stringify({Code: code}),
    });
    if (!response.ok) throw await refused(response);
}

const stepSchema = z.object({
    Required: z.boolean(),
    FirstName: z.string().nullish().transform(value => value ?? ""),
    LastName: z.string().nullish().transform(value => value ?? ""),
    Documents: z.array(z.string()).nullish().transform(value => value ?? []),
});
export type ProfileStep = z.infer<typeof stepSchema>;

export async function getProfileStep(): Promise<ProfileStep> {
    const response = await fetch(self("profile-step"), {credentials: "include", cache: "no-store"});
    if (!response.ok) throw await refused(response);
    return data(response, stepSchema);
}

export async function completeProfileStep(input: {FirstName: string; LastName: string; AcceptedDocuments: string[]}): Promise<void> {
    const response = await fetch(self("profile-step"), {
        method: "POST", credentials: "include", cache: "no-store",
        headers: {"Content-Type": "application/json"}, body: JSON.stringify(input),
    });
    if (!response.ok) throw await refused(response);
}

export async function getManageSignInCode(eventID: string): Promise<boolean> {
    const response = await fetch(manage(eventID, "sign-in-code"), {credentials: "include", cache: "no-store"});
    if (!response.ok) throw await manageApiError(response);
    return (await data(response, enabledSchema)).Enabled;
}

export async function putManageSignInCode(eventID: string, enabled: boolean): Promise<void> {
    const response = await fetch(manage(eventID, "sign-in-code"), {
        method: "PUT", credentials: "include", cache: "no-store",
        headers: {"Content-Type": "application/json"}, body: JSON.stringify({Enabled: enabled}),
    });
    if (!response.ok) throw await manageApiError(response);
}

const issuedSchema = z.object({Code: z.string(), ExpiresAt: z.string()});
export type IssuedSignInCode = z.infer<typeof issuedSchema>;

export async function issueSignInCode(eventID: string, userID: string): Promise<IssuedSignInCode> {
    const response = await fetch(manage(eventID, `participants/${encodeURIComponent(userID)}/sign-in-code`), {
        method: "POST", credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
    return data(response, issuedSchema);
}
