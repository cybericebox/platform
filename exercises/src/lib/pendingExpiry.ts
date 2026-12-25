/**
 * The age limit of the browser drafts (exercisePendingBuffer) and the sweep that enforces it. A module of its own: the
 * account menu runs the sweep on sign-out and must not load the editor's buffer for it.
 */
import { exercisePendingKey } from "@/lib/storageKeys"

/** A draft nobody touched for this long is deleted (on read, when the editor opens and on sign-out). */
export const PENDING_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000

/** Deletes the expired drafts of every user of this browser: on a shared computer the owner may never come back. */
export function sweepExpiredDrafts(): void {
  const prefix = exercisePendingKey("", "").slice(0, -1)
  try {
    const keys: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key?.startsWith(prefix)) keys.push(key)
    }
    for (const key of keys) {
      try {
        const updatedAt = (JSON.parse(window.localStorage.getItem(key) ?? "null") as { updatedAt?: unknown } | null)?.updatedAt
        if (typeof updatedAt === "number" && Date.now() - updatedAt > PENDING_MAX_AGE_MS) window.localStorage.removeItem(key)
      } catch { /* not a draft of ours: left alone */ }
    }
  } catch { /* storage unavailable */ }
}
