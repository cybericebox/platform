import type { ConfirmMethod, SecondFactorStatus } from "@/api/secondFactor"

/**
 * How this person can confirm: their factors (the authenticator first, then a passkey the browser can use), or the
 * password when the account has no second factor. Empty when the only factor is a passkey this browser cannot use.
 */
export function confirmMethods(status: SecondFactorStatus, passkeysUsable: boolean): ConfirmMethod[] {
  if (!status.HasSecondFactor) return ["password"]
  const out: ConfirmMethod[] = []
  if (status.TOTPEnabled) out.push("totp")
  if (status.Passkeys > 0 && passkeysUsable) out.push("passkey")
  return out
}

export const TOTP_DIGITS = 6

/** An authenticator code as typed or pasted: digits only, at most six. */
export function cleanTotpCode(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, TOTP_DIGITS)
}

/**
 * The session was confirmed (here or in another tab) and the confirmation still counts. An account with a second factor
 * counts only a factor: after a recovery code or a password the server would refuse the request again.
 */
export function stepUpFresh(status: SecondFactorStatus, now = Date.now()): boolean {
  if (!status.StepUpMethod || !status.StepUpExpiresAt || !(Date.parse(status.StepUpExpiresAt) > now)) return false
  return !status.HasSecondFactor || status.StepUpMethod === "totp" || status.StepUpMethod === "passkey"
}

/** The page of ID that confirms with a passkey: the server takes it from the sign-in site only. */
export const passkeyPage = (id: string, returnTo: string) => `${id}/step-up/?return_to=${encodeURIComponent(returnTo)}`
