// The step-up of the signed-in person (GET /api/auth/second-factor, POST /api/auth/step-up).
import { apiGet, apiPost } from "@/api/client"

export type StepUpStatus = {
  HasSecondFactor: boolean
  TOTPEnabled: boolean
  Passkeys: number
  /** The step-up of this session while it is fresh; null otherwise. */
  StepUpMethod: string | null
  StepUpExpiresAt: string | null
}

export type ConfirmMethod = "totp" | "passkey" | "password"

/** How this person can confirm: their factors (the authenticator first), or the password without a second factor. */
export function confirmMethods(status: StepUpStatus): ConfirmMethod[] {
  if (!status.HasSecondFactor) return ["password"]
  const out: ConfirmMethod[] = []
  if (status.TOTPEnabled) out.push("totp")
  if (status.Passkeys > 0) out.push("passkey")
  return out
}

/**
 * The session was confirmed (here or in another tab) and the confirmation still counts. An account with a second factor
 * counts only a factor: after a recovery code or a password the server would refuse the request again.
 */
export function stepUpFresh(status: StepUpStatus, now = Date.now()): boolean {
  if (!status.StepUpMethod || !status.StepUpExpiresAt || !(Date.parse(status.StepUpExpiresAt) > now)) return false
  return !status.HasSecondFactor || status.StepUpMethod === "totp" || status.StepUpMethod === "passkey"
}

// The backend takes a passkey confirmation from the sign-in site only, so it happens on its page in another tab.
export const passkeyPage = (id: string, returnTo: string) => `${id}/step-up/?return_to=${encodeURIComponent(returnTo)}`
// A lost factor: the recovery code is taken on the second step of a new sign-in.
export const recoveryPage = (id: string, returnTo: string) => `${id}/sign-in/?reauth=1&return_to=${encodeURIComponent(returnTo)}`

export async function loadStepUp(): Promise<{ status: StepUpStatus; hasPassword: boolean }> {
  const [status, account] = await Promise.all([apiGet<StepUpStatus>("/api/auth/second-factor"), apiGet<{ HasPassword: boolean }>("/api/auth/account")])
  return { status, hasPassword: account.HasPassword }
}

export const getStepUpStatus = () => apiGet<StepUpStatus>("/api/auth/second-factor")

/** An account without a password and without a factor sends an empty password: a recent sign-in confirms it. */
export async function stepUp(method: "totp" | "password", value: string): Promise<void> {
  await apiPost("/api/auth/step-up", method === "totp" ? { Method: "totp", Code: value } : { Method: "password", Password: value })
}
