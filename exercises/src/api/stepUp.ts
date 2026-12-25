// The step-up of the signed-in person, as far as a site that waits for it needs: GET /api/auth/second-factor. The
// confirmation itself happens on the sign-in site, in its window (lib/confirmWindow).
import { apiGet } from "@/api/client"

export type StepUpStatus = {
  HasSecondFactor: boolean
  TOTPEnabled: boolean
  Passkeys: number
  /** The step-up of this session while it is fresh; null otherwise. */
  StepUpMethod: string | null
  StepUpExpiresAt: string | null
}

/**
 * The session is confirmed and the confirmation still counts. An account with a second factor counts only a factor:
 * after a recovery code or a password the server would refuse the request again.
 */
export function stepUpFresh(status: StepUpStatus, now = Date.now()): boolean {
  if (!status.StepUpMethod || !status.StepUpExpiresAt || !(Date.parse(status.StepUpExpiresAt) > now)) return false
  return !status.HasSecondFactor || status.StepUpMethod === "totp" || status.StepUpMethod === "passkey"
}

/** The confirmation page of the sign-in site. */
export const stepUpPage = (id: string) => `${id}/step-up/`

export const getStepUpStatus = () => apiGet<StepUpStatus>("/api/auth/second-factor")
