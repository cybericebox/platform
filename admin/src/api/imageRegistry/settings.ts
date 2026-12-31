/**
 * settings.ts — the platform image registry ("Image registry").
 *
 * Routes:
 *   GET    /api/settings/image-registry               (platform.settings.read)
 *   PUT    /api/settings/image-registry               save (platform.settings.write)
 *   DELETE /api/settings/image-registry               disconnect, returns the cleared view
 *   POST   /api/settings/image-registry/repositories  list the repositories a token can see
 *   POST   /api/settings/image-registry/check         check the tokens now, returns the settings with the results
 *
 * Tokens are write-only: responses carry PushTokenSet / PullTokenSet only. A PUT with an
 * empty PushToken / PullToken keeps the stored one; ClearPullToken removes the pull token.
 *
 * Google Artifact Registry and Amazon ECR have no account and no repository list: Repository opens with the registry host
 * (<location>-docker.pkg.dev/<project>/<repository>/<image>, <account id>.dkr.ecr.<region>.amazonaws.com/<repository>).
 * A token is the JSON key of a service account, or "<access key id>:<secret access key>".
 */
import { ApiError, apiDelete, apiGet, apiPost, apiPut } from "@/api/client"

const BASE = "/api/settings/image-registry"

export type RegistryProvider = "dockerhub" | "ghcr" | "google" | "amazon"
export const REGISTRY_PROVIDERS: RegistryProvider[] = ["dockerhub", "ghcr", "google", "amazon"]

/** "ok" works, "broken" the registry refused the credential, "" never checked. */
export type RegistryCheckState = "ok" | "broken" | ""

/**
 * The last result of the periodic credential check: reason codes and times, never a token. A provider error,
 * throttling or a timeout is not "broken": the state stays and Failure says why the last attempt gave no verdict.
 */
export type RegistryCheck = {
  State: RegistryCheckState
  CheckedAt: string | null
  /** Why a broken credential is broken ("unauthorized"). */
  Reason: string
  AttemptedAt: string | null
  /** Why the last attempt gave no verdict ("" when it did); it is retried. */
  Failure: string
}

export type ImageRegistrySettings = {
  Configured: boolean
  Provider: RegistryProvider | ""
  Account: string
  Repository: string
  PushTokenSet: boolean
  PullTokenSet: boolean
  /** The platform secrets key is not set: tokens cannot be stored. */
  SecretsKeyMissing: boolean
  UpdatedAt: string | null
  PushCheck: RegistryCheck
  /** Empty without a pull token (the push token pulls). */
  PullCheck: RegistryCheck
}

export type ImageRegistrySaveInput = {
  Provider: RegistryProvider
  Account: string
  Repository: string
  /** Empty keeps the stored token (same provider account). */
  PushToken: string
  PullToken: string
  ClearPullToken: boolean
}

export type ImageRegistryListInput = { Provider: RegistryProvider; Account: string; Token: string }

const NO_CHECK: RegistryCheck = { State: "", CheckedAt: null, Reason: "", AttemptedAt: null, Failure: "" }

/** An answer with parts missing (an empty or older one) reads as «not configured»: the card shows its empty form. */
function withDefaultSettings(answer: Partial<ImageRegistrySettings> | null | undefined): ImageRegistrySettings {
  return {
    Configured: false, Provider: "", Account: "", Repository: "", PushTokenSet: false, PullTokenSet: false, SecretsKeyMissing: false,
    UpdatedAt: null, PushCheck: NO_CHECK, PullCheck: NO_CHECK, ...answer,
  } as ImageRegistrySettings
}

export function getImageRegistrySettings(): Promise<ImageRegistrySettings> {
  return apiGet<ImageRegistrySettings>(BASE).then(withDefaultSettings)
}

export function saveImageRegistrySettings(input: ImageRegistrySaveInput): Promise<ImageRegistrySettings> {
  return apiPut<ImageRegistrySettings>(BASE, input)
}

export function clearImageRegistrySettings(): Promise<ImageRegistrySettings> {
  return apiDelete<ImageRegistrySettings>(BASE)
}

export function checkImageRegistryNow(): Promise<ImageRegistrySettings> {
  return apiPost<ImageRegistrySettings>(`${BASE}/check`, {})
}

export async function listImageRegistryRepositories(input: ImageRegistryListInput): Promise<string[]> {
  const result = await apiPost<{ Repositories: string[] | null }>(`${BASE}/repositories`, input)
  return result?.Repositories ?? []
}

/** The refusals of a token that is not a key of its provider (Google, Amazon); Status.Context.token names which one. */
export const ERR_INVALID_KEYS = [22834, 22835]

export type RegistryFailure = { reason: string; token: "push" | "pull" | "" }

/** The admin-visible failure of a registry call: Status.Context.reason / .token of the error. */
export function registryFailure(err: unknown): RegistryFailure | null {
  if (!(err instanceof ApiError)) return null
  const context = (err.body as { Status?: { Context?: { reason?: unknown; token?: unknown } } } | null)?.Status?.Context
  if (!context || typeof context.reason !== "string" || !context.reason) return null
  return { reason: context.reason, token: context.token === "push" || context.token === "pull" ? context.token : "" }
}
