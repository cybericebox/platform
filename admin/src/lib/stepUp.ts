import type { SecondFactorStatus } from "@/api/secondFactor"

/**
 * The session is confirmed and the confirmation still counts. An account with a second factor counts only a factor:
 * after a recovery code or a password the server would refuse the request again.
 */
export function stepUpFresh(status: SecondFactorStatus, now = Date.now()): boolean {
  if (!status.StepUpMethod || !status.StepUpExpiresAt || !(Date.parse(status.StepUpExpiresAt) > now)) return false
  return !status.HasSecondFactor || status.StepUpMethod === "totp" || status.StepUpMethod === "passkey"
}

/** The confirmation page of ID. */
export const stepUpPage = (id: string) => `${id}/step-up/`
