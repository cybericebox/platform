// The second factor of the account and the step-up (the confirmation). The same names as in id-frontend; here only what a
// confirmation needs: the factors are managed on ID.
import { apiGet, apiPost, STEP_UP_REQUIRED } from "@/api/client"
import { getPasskey, type PasskeyCeremony } from "@/lib/passkey"

export { STEP_UP_REQUIRED }

// Stable codes (messages/errors.*.json, synced from the backend catalog).
export const TOTP_INVALID_CODE = 23802
export const STEP_UP_FAILED = 23808
export const TOTP_CODE_USED = 23811
export const WRONG_PASSWORD = 20410
export const REAUTH_REQUIRED = 60429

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

/** The methods a person picks from to confirm. */
export type ConfirmMethod = "totp" | "passkey" | "password"

/** What the person entered for the chosen method. */
export type ConfirmInput = { code?: string; password?: string }

export const getSecondFactorStatus = () => apiGet<SecondFactorStatus>("/api/auth/second-factor")

/**
 * N29: confirm this session for 5 minutes. A passkey runs its own ceremony (the server asks for user verification);
 * the browser prompt throws a DOMException when it is closed (lib/passkey isPasskeyDismissed).
 */
export async function stepUp(method: ConfirmMethod, input: ConfirmInput = {}): Promise<void> {
  if (method === "passkey") {
    const ceremony = await apiPost<PasskeyCeremony>("/api/auth/step-up/passkey/begin", {})
    const Credential = await getPasskey(ceremony.Options)
    await apiPost("/api/auth/step-up", { Method: "passkey", CeremonyID: ceremony.CeremonyID, Credential })
    return
  }
  const body = method === "totp" ? { Method: "totp", Code: input.code ?? "" } : { Method: "password", Password: input.password ?? "" }
  await apiPost("/api/auth/step-up", body)
}
