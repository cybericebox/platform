// The step-up of the signed-in person (GET /api/auth/second-factor, POST /api/auth/step-up), and the confirmation a
// request asks for when the server answers STEP_UP_REQUIRED.
import {z} from "zod";
import {readApiError, readRetryAfter} from "@/api/apiErrors";
import {confirmIdentity} from "@/lib/identityConfirm";
import {requireApiOrigin} from "@/utils/origins";

// STEP_UP_REQUIRED (full code 53801; the detail code, as the API errors carry it, is 3801).
export const STEP_UP_REQUIRED = 3801;

/**
 * Sends the request; an answer STEP_UP_REQUIRED asks the person to confirm (lib/identityConfirm) and sends it once more.
 * The caller sees that answer only when the person cancelled.
 */
export async function confirmable(send: () => Promise<Response>): Promise<Response> {
    const response = await send();
    if (response.status !== 401 || (await readApiError(response.clone())).code !== STEP_UP_REQUIRED) return response;
    return await confirmIdentity() ? send() : response;
}

const statusSchema = z.object({
    HasSecondFactor: z.boolean(), TOTPEnabled: z.boolean(), Passkeys: z.number(),
    // The step-up of this session while it is fresh; null otherwise.
    StepUpMethod: z.string().nullable(), StepUpExpiresAt: z.string().nullable(),
});
export type StepUpStatus = z.infer<typeof statusSchema>;
export type ConfirmMethod = "totp" | "passkey" | "password";

/** How this person can confirm: their factors (the authenticator first), or the password without a second factor. */
export function confirmMethods(status: StepUpStatus): ConfirmMethod[] {
    if (!status.HasSecondFactor) return ["password"];
    const out: ConfirmMethod[] = [];
    if (status.TOTPEnabled) out.push("totp");
    if (status.Passkeys > 0) out.push("passkey");
    return out;
}

/**
 * The session was confirmed (here or in another tab) and the confirmation still counts. An account with a second factor
 * counts only a factor: after a recovery code or a password the server would refuse the request again.
 */
export function stepUpFresh(status: StepUpStatus, now = Date.now()): boolean {
    if (!status.StepUpMethod || !status.StepUpExpiresAt || !(Date.parse(status.StepUpExpiresAt) > now)) return false;
    return !status.HasSecondFactor || status.StepUpMethod === "totp" || status.StepUpMethod === "passkey";
}

// The backend takes a passkey confirmation from the sign-in site only, so it happens on its page in another tab.
export const passkeyPage = (id: string, returnTo: string) => `${id}/step-up/?return_to=${encodeURIComponent(returnTo)}`;
// A lost factor: the recovery code is taken on the second step of a new sign-in.
export const recoveryPage = (id: string, returnTo: string) => `${id}/sign-in/?reauth=1&return_to=${encodeURIComponent(returnTo)}`;

export class StepUpError extends Error {
    constructor(readonly status: number, readonly code?: number, readonly retryAfter?: number) {
        super(`Step-up request failed: ${status}`);
    }
}

async function call(path: string, body?: unknown): Promise<Response> {
    const response = await fetch(`${requireApiOrigin()}/api/auth/${path}`, {
        method: body === undefined ? "GET" : "POST", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(body === undefined ? {} : {"Content-Type": "application/json"})},
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new StepUpError(response.status, (await readApiError(response)).code, readRetryAfter(response));
    return response;
}

async function read<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    return z.object({Data: schema}).parse(await (await call(path)).json()).Data;
}

export const getStepUpStatus = () => read("second-factor", statusSchema);

export async function loadStepUp(): Promise<{status: StepUpStatus; hasPassword: boolean}> {
    const [status, account] = await Promise.all([getStepUpStatus(), read("account", z.object({HasPassword: z.boolean()}))]);
    return {status, hasPassword: account.HasPassword};
}

/** An account without a password and without a factor sends an empty password: a recent sign-in confirms it. */
export async function stepUp(method: "totp" | "password", value: string): Promise<void> {
    await call("step-up", method === "totp" ? {Method: "totp", Code: value} : {Method: "password", Password: value});
}
