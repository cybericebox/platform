// The pulse (backend: GET /api/notifications/pulse): one cheap call per tab that tells the banner bar and
// the inbox button whether anything changed. One loop per tab and scope is shared by every subscriber (the
// shared loop of ui/). Guests are pulsed too (Inbox is null for them), by the clock only.
// No cache:"no-store": the answer carries an ETag and the browser revalidates it with a 304.
import { apiGet } from "@/api/client"
import { createPulseLoop, pulseIntervalMs, pulseJitter, pulseMinGapMs, pulseWait, type PulseLoop } from "@ui/signals/pulseLoop"
import { accountSignals } from "@ui/signals/account"
import { apiOrigin } from "@/lib/origins"
import { onServiceRestored } from "@/lib/serviceStatus"

export const PULSE_SITE = "id"
export const PULSE_INTERVAL_MS = pulseIntervalMs
export const PULSE_JITTER = pulseJitter
export const PULSE_MIN_GAP_MS = pulseMinGapMs

export type PulseInbox = { Cursor: string; Unread: number }
export type Pulse = { Banners: string; Inbox: PulseInbox | null }
export type PulseScope = { site: string; event?: string }

/** Query string of the notification endpoints for a scope (site, and event on an event site). */
export function scopeQuery(scope: PulseScope, extra: Record<string, string> = {}): string {
  const query = new URLSearchParams({ site: scope.site })
  if (scope.event) query.set("event", scope.event)
  for (const [key, value] of Object.entries(extra)) query.set(key, value)
  return `?${query.toString()}`
}

/** Delay to the next pulse: the interval ± jitter. `random` is in [0, 1). */
export function pulseDelay(random: number = Math.random()): number {
  return pulseWait(random)
}

/** Tolerant parse: anything that is not a pulse yields null. */
export function parsePulse(data: unknown): Pulse | null {
  if (!data || typeof data !== "object") return null
  const raw = data as { Banners?: unknown; Inbox?: unknown }
  if (typeof raw.Banners !== "string") return null
  let inbox: PulseInbox | null = null
  if (raw.Inbox && typeof raw.Inbox === "object") {
    const value = raw.Inbox as { Cursor?: unknown; Unread?: unknown }
    inbox = { Cursor: typeof value.Cursor === "string" ? value.Cursor : "", Unread: typeof value.Unread === "number" ? value.Unread : 0 }
  }
  return { Banners: raw.Banners, Inbox: inbox }
}

type Listener = (pulse: Pulse) => void
const loops = new Map<string, { loop: PulseLoop<Pulse>; listeners: number }>()
const loopKey = (scope: PulseScope) => `${scope.site}|${scope.event ?? ""}`

/** Subscribe to the tab's pulse of a scope. A late subscriber gets the latest pulse right away. Returns the unsubscribe. */
export function subscribePulse(scope: PulseScope, listener: Listener): () => void {
  const key = loopKey(scope)
  let held = loops.get(key)
  if (!held) {
    const loop = createPulseLoop<Pulse>({
      fetch: () => apiGet<unknown>(`/api/notifications/pulse${scopeQuery(scope)}`, undefined, { required: false }).then(parsePulse),
      restored: onServiceRestored, signedIn: (pulse) => !!pulse.Inbox,
      // The signals watch the account scope; an event's pulse is asked by its clock.
      signals: scope.event ? undefined : () => accountSignals(apiOrigin, scope.site),
    })
    held = { loop, listeners: 0 }
    loops.set(key, held)
  }
  const joined = held
  joined.listeners += 1
  const leave = joined.loop.subscribe(listener)
  return () => {
    leave()
    joined.listeners -= 1
    if (joined.listeners <= 0 && loops.get(key) === joined) loops.delete(key)
  }
}

/** An immediate pulse outside the throttle (after the user's own action). */
export function pulseNow(scope: PulseScope): void {
  loops.get(loopKey(scope))?.loop.now(true)
}
