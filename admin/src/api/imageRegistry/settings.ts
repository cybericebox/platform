/**
 * settings.ts — the platform image registry ("Image registry"). It is set by the environment of the server: the panel only
 * shows it, and no answer carries a key.
 *
 * Routes:
 *   GET  /api/settings/image-registry        (platform.settings.read)
 *   POST /api/settings/image-registry/check  check the keys now, returns the same view (platform.settings.write)
 */
import { apiGet, apiPost } from "@/api/client"

const BASE = "/api/settings/image-registry"

export type RegistryProvider = "dockerhub" | "ghcr" | "google" | "amazon"

/** "ok" works, "broken" the key does not work, "" never checked. */
export type RegistryCheckState = "ok" | "broken" | ""

/**
 * The last result of checking a key: reason codes and times, never the key. A provider error, throttling or a timeout
 * is not "broken": the state stays and Failure says why the last attempt gave no verdict.
 */
export type RegistryCheck = {
  State: RegistryCheckState
  CheckedAt: string | null
  /** Why a broken key is broken ("unauthorized", "not_found", "invalid_key", "password_too_long"). */
  Reason: string
  AttemptedAt: string | null
  /** Why the last attempt gave no verdict ("" when it did); it is retried. */
  Failure: string
}

export type ImageRegistrySettings = {
  Configured: boolean
  Provider: RegistryProvider | ""
  Repository: string
  /** There is a separate key for reading; without it the write key reads. */
  PullKeySet: boolean
  PushCheck: RegistryCheck
  /** Empty without a read key. */
  PullCheck: RegistryCheck
}

const NO_CHECK: RegistryCheck = { State: "", CheckedAt: null, Reason: "", AttemptedAt: null, Failure: "" }

/** An answer with parts missing (an empty or older one) reads as «not set». */
function withDefaults(answer: Partial<ImageRegistrySettings> | null | undefined): ImageRegistrySettings {
  return { Configured: false, Provider: "", Repository: "", PullKeySet: false, PushCheck: NO_CHECK, PullCheck: NO_CHECK, ...answer }
}

export function getImageRegistrySettings(): Promise<ImageRegistrySettings> {
  return apiGet<ImageRegistrySettings>(BASE).then(withDefaults)
}

export function checkImageRegistryNow(): Promise<ImageRegistrySettings> {
  return apiPost<ImageRegistrySettings>(`${BASE}/check`, {}).then(withDefaults)
}
