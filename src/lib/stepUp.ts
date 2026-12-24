import type { ConfirmMethod, SecondFactorStatus, StepUpMethod } from "@/api/secondFactor"

// Methods that may confirm a change of the factors of an account that has one (backend Method.ConfirmsFactorChange).
const FACTOR_CHANGE: readonly StepUpMethod[] = ["passkey", "totp", "recovery-code"]

/** The session holds a fresh step-up that confirms a factor change: no confirmation needs to be asked for. */
export function factorStepUpFresh(status: SecondFactorStatus | null, now = Date.now()): boolean {
  if (!status?.StepUpMethod || !status.StepUpExpiresAt || !FACTOR_CHANGE.includes(status.StepUpMethod)) return false
  return Date.parse(status.StepUpExpiresAt) > now
}

/**
 * The session is confirmed for an action and the confirmation still counts. An account with a second factor counts only
 * a factor: after a recovery code or a password the server would refuse the request again.
 */
export function stepUpFresh(status: SecondFactorStatus, now = Date.now()): boolean {
  if (!status.StepUpMethod || !status.StepUpExpiresAt || !(Date.parse(status.StepUpExpiresAt) > now)) return false
  return !status.HasSecondFactor || status.StepUpMethod === "totp" || status.StepUpMethod === "passkey"
}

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

/** The text of the downloaded or copied codes: the heading lines, a blank line, one code a line. */
export function recoveryCodesText(codes: readonly string[], heading: readonly string[]): string {
  return [...heading, "", ...codes].join("\n") + "\n"
}

// Recovery codes are 12 characters of Crockford's base32 (backend secondFactorModel): no I, L, O or U.
const RECOVERY_CODE = /^[0-9A-HJKMNP-TV-Z]{12}$/

/** A recovery code as the backend reads it: case, spaces and dashes do not matter, O reads as 0, I and L as 1. */
export function normalizeRecoveryCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1")
}

/** The code has the shape of a recovery code (after normalizeRecoveryCode). */
export function isRecoveryCode(raw: string): boolean {
  return RECOVERY_CODE.test(normalizeRecoveryCode(raw))
}

/** A base32 secret in groups of four, easier to type into an app. */
export function groupSecret(secret: string): string {
  return secret.replace(/\s+/g, "").replace(/(.{4})(?=.)/g, "$1 ")
}
