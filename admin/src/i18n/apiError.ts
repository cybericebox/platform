// Localize an API error by its stable numeric code (Status.Code), NOT by the
// backend's English Status.Message. The backend is the source of truth for codes
// and English text (ui/errors/en.json is generated from it; one set for every site);
// uk overrides per code. Resolution: uk → en → generic. A non-API error (network/parse) or an
// error without a code falls back to the generic UI-language message.
//
// ui/errors/uk.json may be partial: codes without a uk entry fall through
// to the English catalog until translated.
import errorsEn from "../../../ui/errors/en.json"
import { ApiError } from "@/api/client"
import { isOverloadCode, isOverloadError } from "@/api/retry"
import { activeCatalog } from "./catalogs"
import { t } from "./t"

const en = errorsEn as Record<string, string>

/** "45 s", "3 min", "2 h" in the units of the interface language: the wait from a Retry-After value, rounded up. */
export function formatWait(seconds: number): string {
  if (seconds < 60) return t("error.wait.seconds", { count: Math.max(1, Math.ceil(seconds)) })
  if (seconds < 3600) return t("error.wait.minutes", { count: Math.ceil(seconds / 60) })
  return t("error.wait.hours", { count: Math.ceil(seconds / 3600) })
}

// Fills the {name} places of a catalog message from the public context of the error (the events of a head, …).
function withContext(message: string, err: ApiError): string {
  const context = (err.body as { Status?: { Context?: Record<string, unknown> } } | null | undefined)?.Status?.Context
  return context ? message.replace(/\{([a-z_]+)\}/g, (place, name: string) => typeof context[name] === "string" || typeof context[name] === "number" ? String(context[name]) : place) : message
}

export function localizedError(err: unknown): string {
  // the overrides of the active language over the English texts
  const own = activeCatalog().errors
  if (err instanceof ApiError && err.status === 429) {
    // A bucket-limiter 429 has an empty body (no code); Retry-After is the only hint.
    if (err.retryAfter) return t("error.rateLimited", { wait: formatWait(err.retryAfter) })
    if (err.code == null) return t("error.rateLimitedNoWait")
  }
  // The overload codes always read as the one overloaded line (with its retry), not as their catalog texts.
  if (err instanceof ApiError && isOverloadCode(err.code)) return t("error.overloaded")
  if (err instanceof ApiError && err.code != null) {
    const key = String(err.code)
    const msg = own[key] ?? en[key]
    if (msg) return withContext(msg, err)
  }
  // The server's overload signal (a 503 with Retry-After, an overload code) without a catalog message; reads were already retried.
  if (isOverloadError(err)) return t("error.overloaded")
  return t("error.generic")
}

/** The catalog message when the error carries a known code, else `fallback`. */
export function errorOr(err: unknown, fallback: string): string {
  if (err instanceof ApiError && (err.code != null || err.status === 429 || isOverloadError(err))) {
    const message = localizedError(err)
    if (message !== t("error.generic")) return message
  }
  return fallback
}
