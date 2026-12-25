// The step-up (the confirmation) of the signed-in person, as far as a site that waits for it needs. The confirmation
// itself happens on ID, in its window (lib/confirmWindow); the factors are managed on ID.
import { apiGet, STEP_UP_REQUIRED } from "@/api/client"

export { STEP_UP_REQUIRED }

/** How a step-up (or the session behind it) was confirmed. */
export type StepUpMethod = "passkey" | "totp" | "password" | "recent-sign-in" | "recovery-code"

/** GET /api/auth/second-factor, the fields a confirmation reads. */
export interface SecondFactorStatus {
  TOTPEnabled: boolean
  /** Passkeys that count as a factor. */
  Passkeys: number
  HasSecondFactor: boolean
  StepUpMethod: StepUpMethod | null
  StepUpExpiresAt: string | null
}

export const getSecondFactorStatus = () => apiGet<SecondFactorStatus>("/api/auth/second-factor")
