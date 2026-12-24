// The confirmation a request asks for when the server answers STEP_UP_REQUIRED, and what the waiting page reads of it
// (GET /api/auth/second-factor). The confirmation itself happens on the sign-in site, in its window (lib/confirmWindow).
import {z} from "zod";
import {readApiError} from "@/api/apiErrors";
import {actionToConfirm, confirmIdentity} from "@/lib/identityConfirm";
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
    const action = actionToConfirm(await response.clone().json().catch(() => null));
    return await confirmIdentity(action) ? send() : response;
}

const statusSchema = z.object({
    HasSecondFactor: z.boolean(), TOTPEnabled: z.boolean(), Passkeys: z.number(),
    // The step-up of this session while it is fresh; null otherwise.
    StepUpMethod: z.string().nullable(), StepUpExpiresAt: z.string().nullable(),
});
export type StepUpStatus = z.infer<typeof statusSchema>;

/**
 * The session is confirmed and the confirmation still counts. An account with a second factor counts only a factor:
 * after a recovery code or a password the server would refuse the request again.
 */
export function stepUpFresh(status: StepUpStatus, now = Date.now()): boolean {
    if (!status.StepUpMethod || !status.StepUpExpiresAt || !(Date.parse(status.StepUpExpiresAt) > now)) return false;
    return !status.HasSecondFactor || status.StepUpMethod === "totp" || status.StepUpMethod === "passkey";
}

/** The confirmation page of the sign-in site. */
export const stepUpPage = (id: string) => `${id}/step-up/`;

export async function getStepUpStatus(): Promise<StepUpStatus> {
    const response = await fetch(`${requireApiOrigin()}/api/auth/second-factor`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw new Error(`Step-up status failed: ${response.status}`);
    return z.object({Data: statusSchema}).parse(await response.json()).Data;
}
