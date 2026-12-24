// Localize an API error by its stable numeric code (Status.Code), NOT by the
// backend's English Status.Message. The backend is the source of truth for codes
// and English text (messages/errors.en.json is generated from it); uk overrides
// per code. Resolution: uk → en → generic. A non-API error (network/parse) or an
// error without a code falls back to the generic UI-language message.
//
// errors.uk.json is intentionally partial: codes without a uk entry fall through
// to the English catalog until translated.
import errorsEn from "../../messages/errors.en.json"
import { ApiError } from "@/api/client"
import { isOverloadCode, isOverloadError } from "@/api/retry"
import { activeCatalog } from "./catalogs"
import { t } from "./t"

const en = errorsEn as Record<string, string>

/** The catalog text (uk, else en) of the error's code, or null when the code has none. */
export function catalogError(err: unknown): string | null {
  if (err instanceof ApiError && err.code != null) {
    const key = String(err.code)
    return activeCatalog().errors[key] ?? en[key] ?? null
  }
  return null
}

export function localizedError(err: unknown): string {
  // 429 (the request limiter or an auth lockout): no per-code text, tell how long to wait.
  if (err instanceof ApiError && err.status === 429) {
    return err.retryAfterSeconds
      ? t("error.tooManyRequests.wait", { seconds: err.retryAfterSeconds })
      : t("error.tooManyRequests")
  }
  // The overload codes always read as the one overloaded line (with its retry), not as their catalog texts.
  if (err instanceof ApiError && isOverloadCode(err.code)) return t("error.overloaded")
  if (err instanceof ApiError && err.code != null) {
    const key = String(err.code)
    const msg = activeCatalog().errors[key] ?? en[key]
    if (msg) return msg
  }
  // The server's overload signal (a 503 with Retry-After, an overload code) without a catalog message; reads were already retried.
  if (err instanceof ApiError && isOverloadError(err)) return t("error.overloaded")
  return t("error.generic")
}

/** The catalog text of the error, or the page's own words when it has none. */
export function errorOr(err: unknown, fallback: string): string {
  if (err instanceof ApiError && (err.code != null || err.status === 429 || isOverloadError(err))) {
    const message = localizedError(err)
    if (message !== t("error.generic")) return message
  }
  return fallback
}
