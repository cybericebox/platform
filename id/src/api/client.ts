// Minimal fetch-based API client.
// The API origin is https://api.<NEXT_PUBLIC_DOMAIN>: every
// frontend calls the single api host cross-origin with credentials included,
// and the browser stores/sends the host-scoped session cookie. No silent-auth
// bootstrap — a plain credentialed fetch is authoritative.

import { actionToConfirm, confirmIdentity } from "@/lib/identityConfirm"
import { appPath, barePath } from "@/lib/language"
import { apiOrigin } from "@/lib/origins"
import { isNetworkOutage, isUnreachableResponse, reportServiceUnavailable } from "@/lib/serviceStatus"
import { COOKIE_RETURN_TO } from "@/lib/storageKeys"
import { fetchWithOverloadRetry, parseRetryAfterSeconds } from "./retry"

const BASE_URL = apiOrigin

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown,
    message?: string,
    // Sign-in URL advertised by the backend via the X-Sign-In-URL header on 401,
    // so callers can redirect without computing the address.
    public readonly signInUrl?: string,
    // Stable numeric FullCode from the envelope (Status.Code). This — not the
    // English message — is the i18n key callers localize against (see i18n/apiError).
    public readonly code?: number,
    // Retry-After header, in seconds (the wait the backend asks for); on a 429 or 503 it marks an overload
    // answer (api/retry).
    public readonly retryAfter?: number,
    // X-Request-ID of the response: the id under which the backend journaled a 5xx
    // (readable cross-origin only when the API exposes it in Access-Control-Expose-Headers).
    public readonly requestId?: string
  ) {
    super(message ?? `API error ${status}`)
    this.name = "ApiError"
  }
}

// ApiOptions controls cross-cutting request behavior.
//   required (default true) — a 401 writes the cib_return_to cookie and redirects
//       the browser to the backend-advertised sign-in page (X-Sign-In-URL).
//       The promise never resolves (navigation is underway), so no catch/finally
//       runs on the caller.
//   required: false — opt out (e.g. fetchMe, which treats 401 as "anonymous").
//       The 401 is thrown as ApiError so the caller can handle it.
//   retry (default true) — a GET answered 429/503 is tried again with backoff
//       (api/retry); the promise stays pending meanwhile. Mutations never repeat.
//   retry: false — return the first answer (a caller that retries on its own).
//   freshBody — makes the body of the repeat after a confirmation: a single-use value (a bot-check token) must not
//       go twice.
export type ApiOptions = { required?: boolean; retry?: boolean; freshBody?: () => Promise<unknown> }

// STEP_UP_REQUIRED (HTTP 401): the action needs a fresh confirmation (POST /api/auth/step-up), the session is alive. It is
// never sent to the sign-in page: request() asks for the confirmation (lib/identityConfirm) and repeats the request once;
// a caller sees this code only when the person cancelled.
export const STEP_UP_REQUIRED = 53801

// SECOND_FACTOR_ENROLMENT_REQUIRED (HTTP 403): a platform super administrator has no second factor yet, so every route but
// the enrolment refuses. Any such answer sends the browser to the enrolment screen and back (redirectToEnrolment).
export const SECOND_FACTOR_ENROLMENT_REQUIRED = 63812
const ENROLMENT_PATH = "/second-factor"
// The confirmation itself never asks for a confirmation.
const STEP_UP_PATH = "/api/auth/step-up"

// portless strips the port from a URL and forces https:, matching the backend's
// expectations for return_to (port-free, https-only). Returns the input unchanged
// in non-browser contexts (SSR/static export safety).
function portless(href: string): string {
  if (typeof window === "undefined") return href
  try {
    const u = new URL(href)
    u.port = ""
    u.protocol = "https:"
    return u.toString()
  } catch {
    console.warn("[client] portless: unexpected unparseable URL:", href)
    return href
  }
}

// writeReturnToCookie writes the current page URL (portless, https) as the
// cib_return_to cookie the backend consumes at session creation. The backend rejects
// URLs with a port and requires https, so the value must be portless https.
function writeReturnToCookie(): void {
  if (typeof window === "undefined") return
  document.cookie = `${COOKIE_RETURN_TO}=${encodeURIComponent(portless(window.location.href))}; path=/; SameSite=Lax; Secure`
}

// redirectToSignInPage is inlined here (no import of lib/auth) to avoid a
// circular dependency, since lib/auth imports ApiError from this module.
// The return_to is carried by the cookie written before calling this function;
// we navigate directly to signInUrl without appending query params.
// replace() is used so the 401'd page is NOT left in browser history, preventing
// a back-button re-triggering the 401 redirect loop.
function redirectToSignInPage(signInUrl: string | null): void {
  if (typeof window === "undefined") return
  // resolved, not glued: the portless origin ends with a slash, and a doubled one is another address (404 on a static host)
  window.location.replace(signInUrl || new URL(appPath("/sign-in/"), portless(window.location.origin)).toString())
}

// redirectToEnrolment sends the browser to the forced second-factor screen, which returns to the current page. Inlined
// here (like redirectToSignInPage) so the client stays free of other modules. It does nothing on the screen itself.
function redirectToEnrolment(): boolean {
  if (typeof window === "undefined") return false
  if (barePath(window.location.pathname).replace(/\/+$/, "") === ENROLMENT_PATH) return false
  window.location.replace(`${appPath(ENROLMENT_PATH)}/?return_to=${encodeURIComponent(portless(window.location.href))}`)
  return true
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  opts: ApiOptions = {},
  confirmed = false
): Promise<T> {
  const url = `${BASE_URL}${path}`

  const doFetch = () => fetch(url, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  })

  let res: Response
  try {
    // Only the final answer reaches the outage report below, so a retried 503 never reports an outage.
    res = (opts.retry ?? true)
      ? await fetchWithOverloadRetry(doFetch, { method: init.method ?? "GET", signal: init.signal })
      : await doFetch()
  } catch (err) {
    // Network failure (backend down, DNS, offline) → app-wide outage modal; a
    // caller abort or timeout is not an outage.
    if (isNetworkOutage(err, init.signal)) reportServiceUnavailable()
    throw err
  }
  // Keep the modal until its session-aware recovery probe succeeds.
  if (isUnreachableResponse(res.status, res.headers.get("X-Request-ID"), res.headers.get("Retry-After"))) reportServiceUnavailable()

  const contentType = res.headers.get("content-type") ?? ""
  const raw = await res.text()
  let parsed: unknown = raw
  if (raw && contentType.includes("application/json")) {
    try {
      parsed = JSON.parse(raw)
    } catch {
      // Malformed JSON body — keep the raw text rather than throwing.
      parsed = raw
    }
  }
  // (empty body → parsed stays "" → envelope undefined → handled below)

  // Centralized auth handling: required (default true) → write cib_return_to cookie
  // and redirect to sign-in. Returning a never-resolving promise stops the
  // caller's success/catch paths from running while the browser navigates away.
  // required:false → fall through to throw ApiError so callers treat it as anon.
  // A step-up request is no dead session: the person confirms it is them and the same request goes again, once.
  const code401 = res.status === 401 && parsed && typeof parsed === "object"
    ? (parsed as { Status?: { Code?: number } }).Status?.Code : undefined
  if (code401 === STEP_UP_REQUIRED && !confirmed && !path.startsWith(STEP_UP_PATH) && await confirmIdentity(actionToConfirm(parsed))) {
    const again = opts.freshBody ? { ...init, body: JSON.stringify(await opts.freshBody()) } : init
    return request<T>(path, again, opts, true)
  }
  if (res.status === 401 && (opts.required ?? true) && code401 !== STEP_UP_REQUIRED) {
    writeReturnToCookie()
    redirectToSignInPage(res.headers.get("X-Sign-In-URL"))
    return new Promise<never>(() => {})
  }

  // A super administrator without a second factor: the one enrolment screen, then back here. The promise never resolves.
  if (res.status === 403 && parsed && typeof parsed === "object"
    && (parsed as { Status?: { Code?: number } }).Status?.Code === SECOND_FACTOR_ENROLMENT_REQUIRED && redirectToEnrolment()) {
    return new Promise<never>(() => {})
  }

  // The backend wraps every JSON response in an envelope: { Status: { Code,
  // Message }, Data }. Unwrap it here so callers receive the payload directly.
  const envelope =
    parsed && typeof parsed === "object"
      ? (parsed as { Status?: { Code?: number; Message?: string }; Data?: unknown })
      : undefined

  if (!res.ok) {
    throw new ApiError(
      res.status,
      parsed,
      envelope?.Status?.Message,
      res.headers.get("X-Sign-In-URL") ?? undefined,
      envelope?.Status?.Code,
      parseRetryAfterSeconds(res.headers.get("Retry-After")),
      res.headers.get("X-Request-ID") ?? undefined
    )
  }

  // Data is absent for empty 200s (e.g. DELETE) — return undefined in that case.
  return (envelope ? envelope.Data : parsed) as T
}

// apiUrl builds an absolute URL against the API origin (api.<domain>) for cases
// that CANNOT go through fetch() — full-page navigations such as OAuth redirects
// (window.location.href = ...). Without it a relative "/api/..." resolves against
// the CURRENT frontend origin (id.<domain>) and 404s. Same BASE_URL the fetch
// helpers use, so both stay on the one API host.
export function apiUrl(path: string): string {
  return `${BASE_URL}${path}`
}

/**
 * mediaUrl — the backend returns stored media (avatars) as API-relative paths
 * like "/api/auth/avatar/<id>"; resolve them against api.<domain>. Absolute
 * URLs pass through unchanged.
 */
export function mediaUrl(src: string | undefined | null): string | undefined {
  if (!src) return undefined
  return src.startsWith("/") ? apiUrl(src) : src
}

export function apiGet<T>(path: string, init?: RequestInit, opts?: ApiOptions): Promise<T> {
  return request<T>(path, { ...init, method: "GET" }, opts)
}

export function apiPost<T>(
  path: string,
  body: unknown,
  init?: RequestInit,
  opts?: ApiOptions
): Promise<T> {
  return request<T>(path, { ...init, method: "POST", body: JSON.stringify(body) }, opts)
}

export function apiPut<T>(
  path: string,
  body: unknown,
  init?: RequestInit,
  opts?: ApiOptions
): Promise<T> {
  return request<T>(path, { ...init, method: "PUT", body: JSON.stringify(body) }, opts)
}

export function apiPatch<T>(
  path: string,
  body: unknown,
  init?: RequestInit,
  opts?: ApiOptions
): Promise<T> {
  return request<T>(path, { ...init, method: "PATCH", body: JSON.stringify(body) }, opts)
}

export function apiDelete<T>(
  path: string,
  init?: RequestInit,
  opts?: ApiOptions,
  body?: unknown
): Promise<T> {
  return request<T>(
    path,
    { ...init, method: "DELETE", ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    opts
  )
}
