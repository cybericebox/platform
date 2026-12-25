// The wish to download one's data, kept over the new sign-in it needs. Only this tab, only the same account, once, and
// for ten minutes. Deliberately not a URL parameter: a link from someone else must not start a download.
import { STORAGE_EXPORT_AFTER_SIGN_IN } from "./storageKeys"

const TTL_MS = 10 * 60_000

export function rememberExport(userId: string, now = Date.now()): void {
  try {
    sessionStorage.setItem(STORAGE_EXPORT_AFTER_SIGN_IN, JSON.stringify({ user: userId, at: now }))
  } catch {
    /* without storage the person presses the button again */
  }
}

/** True when this account asked for its data just before signing in again; the mark is gone either way. */
export function takeExport(userId: string, now = Date.now()): boolean {
  try {
    const raw = sessionStorage.getItem(STORAGE_EXPORT_AFTER_SIGN_IN)
    sessionStorage.removeItem(STORAGE_EXPORT_AFTER_SIGN_IN)
    if (!raw) return false
    const mark = JSON.parse(raw) as { user?: unknown; at?: unknown }
    return mark.user === userId && typeof mark.at === "number" && now >= mark.at && now - mark.at <= TTL_MS
  } catch {
    return false
  }
}
