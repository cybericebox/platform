// The second factor of the account and the step-up (backend routes N25-N29, access-control design §6.6). The signed-in
// calls keep the client's default: a dead session (401) goes to sign-in and back, while a 401 STEP_UP_REQUIRED reaches
// the caller (api/client). Only the second step of a sign-in opts out: there is no session yet, so its 401 is shown on the page.
import { appPath } from "@/lib/language"
import { apiDelete, apiGet, apiPost, SECOND_FACTOR_ENROLMENT_REQUIRED, STEP_UP_REQUIRED, type ApiOptions } from "@/api/client"
import { createPasskey, getPasskey, type PasskeyCeremony } from "@/lib/passkey"

export { SECOND_FACTOR_ENROLMENT_REQUIRED, STEP_UP_REQUIRED }

// Stable codes (messages/errors.*.json, synced from the backend catalog).
export const TOTP_INVALID_CODE = 23802
export const TOTP_SETUP_EXPIRED = 23805
export const LAST_FACTOR = 23806
export const STEP_UP_FAILED = 23808
export const STEP_UP_METHOD_NOT_ALLOWED = 23809
export const TOTP_CODE_USED = 23811
export const RECOVERY_SIGN_IN_FAILED = 53807
export const CONFIRM_LINK_INVALID = 23813
export const CONFIRM_LINK_EXPIRED = 23814
export const NOTHING_TO_CONFIRM = 23815
/** The 5 mails of the held factor are used up: the setup starts again. */
export const CONFIRM_MAIL_LIMIT = 23816
/** The authenticator secret was replaced while the first factor waited for its mail link: the setup starts again. */
export const TOTP_SECRET_CHANGED = TOTP_SETUP_EXPIRED
export const WRONG_PASSWORD = 20410
export const REAUTH_REQUIRED = 60429

/** How a step-up (or the session behind it) was confirmed. */
export type StepUpMethod = "passkey" | "totp" | "password" | "recent-sign-in" | "recovery-code"

/** The first factor of a super administrator that waits for the link mailed to the account (it counts only once the link is opened). */
export interface PendingFactor {
  Kind: "totp" | "passkey"
  /** the address the link went to, masked (a***@example.org) */
  Email: string
  ExpiresAt: string
  /** When a new link may be asked for; null when the limit of mails is used up. */
  ResendAvailableAt: string | null
}

/** What adding a factor answers: the recovery codes (first factor, activated at once) or Pending (held for the mail link). */
export interface FactorResult {
  RecoveryCodes: string[]
  Pending: PendingFactor | null
}

/** GET /api/auth/second-factor. */
export interface SecondFactorStatus {
  TOTPEnabled: boolean
  TOTPConfirmedAt: string | null
  /** Passkeys that count as a factor (user verification, not compromised). */
  Passkeys: number
  RecoveryCodesLeft: number
  HasSecondFactor: boolean
  /** A platform super administrator without a factor: every route but the enrolment answers 403 until one is set up. */
  EnrolmentRequired?: boolean
  /** The account has a password, so the enrolment asks for it (otherwise a recent sign-in counts). */
  HasPassword?: boolean
  /** The first factor of this session that waits for the mail link; null when none. */
  Pending?: PendingFactor | null
  /** The step-up of this session while it is fresh; null otherwise. */
  StepUpMethod: StepUpMethod | null
  StepUpExpiresAt: string | null
}

export interface TotpEnrolment {
  /** base32, for typing into the app */
  Secret: string
  /** otpauth:// URI, drawn as the QR code */
  URI: string
}

/** The methods a person picks from to confirm. */
export type ConfirmMethod = "totp" | "passkey" | "password"

/** What the person entered for the chosen method. */
export type ConfirmInput = { code?: string; password?: string }

export function getSecondFactorStatus(opts?: ApiOptions): Promise<SecondFactorStatus> {
  return opts ? apiGet<SecondFactorStatus>("/api/auth/second-factor", undefined, opts) : apiGet<SecondFactorStatus>("/api/auth/second-factor")
}

/** The forced-enrolment screen, with the page to continue to afterwards. */
export function enrolmentUrl(returnTo: string): string {
  const target = typeof window === "undefined" ? returnTo : new URL(returnTo, window.location.origin).href
  return `${appPath("/second-factor/")}?return_to=${encodeURIComponent(target)}`
}

/**
 * Where a fresh sign-in goes: the enrolment screen when the account must set up a second factor first, else `url`.
 * A failed status read keeps `url` (the enrolment gate still catches the person on the next call).
 */
export async function afterSignInUrl(url: string): Promise<string> {
  try {
    const status = await getSecondFactorStatus({ required: false, retry: false })
    if (status?.EnrolmentRequired) return enrolmentUrl(url)
  } catch {
    // keep url
  }
  return url
}

/**
 * Registers a passkey (begin, the browser ceremony, finish). The current password confirms it when the account has one.
 * Returns the recovery codes: 10 when this is the first second factor of the account, [] otherwise.
 */
export async function registerPasskey(name: string, currentPassword?: string): Promise<string[]> {
  return (await registerPasskeyFactor(name, currentPassword)).RecoveryCodes
}

/** Like registerPasskey, but also tells when the factor is held for the mail link (Pending) instead of activated. */
export async function registerPasskeyFactor(name: string, currentPassword?: string): Promise<FactorResult> {
  const ceremony = await apiPost<PasskeyCeremony>("/api/auth/passkeys/registration/begin", currentPassword ? { CurrentPassword: currentPassword } : {})
  const credential = await createPasskey(ceremony.Options)
  const data = await apiPost<{ RecoveryCodes?: string[] | null; Pending?: PendingFactor | null } | undefined>("/api/auth/passkeys/registration/finish", {
    CeremonyID: ceremony.CeremonyID,
    Name: name,
    Credential: credential,
  })
  return { RecoveryCodes: data?.RecoveryCodes ?? [], Pending: data?.Pending ?? null }
}

/** N25: a new secret. The first factor confirms with the current password (or a fresh step-up). */
export function beginTotp(currentPassword?: string): Promise<TotpEnrolment> {
  return apiPost<TotpEnrolment>("/api/auth/totp/begin", currentPassword ? { CurrentPassword: currentPassword } : {})
}

/** N26: the first code. Returns the 10 recovery codes for the first factor, [] for a further one. */
export async function finishTotp(code: string): Promise<string[]> {
  return (await finishTotpFactor(code)).RecoveryCodes
}

/** Like finishTotp, but also tells when the factor is held for the mail link (Pending, no codes yet). */
export async function finishTotpFactor(code: string): Promise<FactorResult> {
  const data = await apiPost<{ RecoveryCodes?: string[] | null; Pending?: PendingFactor | null } | undefined>("/api/auth/totp/finish", { Code: code })
  return { RecoveryCodes: data?.RecoveryCodes ?? [], Pending: data?.Pending ?? null }
}

/**
 * Confirms the held first factor with the token of the mailed link (same session). Returns the factor and its recovery
 * codes, shown once. A dead session (401) is thrown, not redirected: the link must survive the sign-in round trip.
 */
export async function confirmSecondFactor(token: string): Promise<{ Kind: string; RecoveryCodes: string[] }> {
  const data = await apiPost<{ Kind?: string; RecoveryCodes?: string[] | null } | undefined>("/api/auth/second-factor/confirm", { Token: token }, undefined, { required: false })
  return { Kind: data?.Kind ?? "", RecoveryCodes: data?.RecoveryCodes ?? [] }
}

/** Mails a new link (the previous one stops working); at most once a minute, 5 mails per held factor. */
export async function resendSecondFactorMail(): Promise<PendingFactor | null> {
  const data = await apiPost<{ Pending?: PendingFactor | null } | undefined>("/api/auth/second-factor/resend", undefined)
  return data?.Pending ?? null
}

/** N27: needs a step-up made with a factor or a recovery code. */
export function removeTotp(): Promise<void> {
  return apiDelete<void>("/api/auth/totp")
}

/** N28: 10 new codes in place of the old ones, shown once. */
export async function regenerateRecoveryCodes(): Promise<string[]> {
  const data = await apiPost<{ RecoveryCodes: string[] | null }>("/api/auth/recovery-codes", {})
  return data?.RecoveryCodes ?? []
}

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

/** What a first step of a sign-in (password, Google link, setup) answers: where to go, or that the second step is due. */
export type FirstStepResult = { RedirectURL?: string; SecondStep?: boolean }

/**
 * The second step page for the router; return_to only feeds its "start over" link, the server keeps the real target.
 * No host and no language prefix: the router stays in the build that is loaded (and adds its own prefix), whatever
 * language is shown. An address with the prefix of a language switched to in place would load the other build.
 */
export function secondStepPath(returnTo?: string): string {
  return `/sign-in/second-step/${returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : ""}`
}

/** What the sign-in waiting in this browser may be finished with, besides a recovery code. */
export type SecondStepMethods = { TOTP: boolean; Passkey: boolean }

const SECOND_STEP = "/api/auth/sign-in/second-step"
// required:false — a 401 means "sign in again" or a wrong code and is shown here, not "go to sign-in".
const inline = { required: false } as const

export function getSecondStep(): Promise<SecondStepMethods> {
  return apiGet<SecondStepMethods>(SECOND_STEP, undefined, inline)
}

export async function secondStepWithCode(kind: "totp" | "recovery", Code: string): Promise<string> {
  const { RedirectURL } = await apiPost<{ RedirectURL: string }>(`${SECOND_STEP}/${kind}`, { Code }, undefined, inline)
  return RedirectURL
}

export async function secondStepWithPasskey(): Promise<string> {
  const ceremony = await apiPost<PasskeyCeremony>(`${SECOND_STEP}/passkey/begin`, {}, undefined, inline)
  const Credential = await getPasskey(ceremony.Options)
  const { RedirectURL } = await apiPost<{ RedirectURL: string }>(`${SECOND_STEP}/passkey`, { CeremonyID: ceremony.CeremonyID, Credential }, undefined, inline)
  return RedirectURL
}
