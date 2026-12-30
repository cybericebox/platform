// One notifications pulse loop per tab, shared by the banner bar and the inbox bell (the shared loop of ui/).
// GET /api/notifications/pulse answers with the banner list version and (signed in) the inbox cursor and
// unread count. It supports ETag/304, so it is never fetched with cache:"no-store".
import { apiGet } from "@/api/client"
import { createPulseLoop, pulseIntervalMs, pulseJitter, pulseMinGapMs, pulseWait, type PulseLoop } from "@ui/signals/pulseLoop"
import { accountSignals } from "@ui/signals/account"
import { apiOrigin } from "@/lib/origins"
import { onServiceRestored } from "@/lib/serviceStatus"

export const PULSE_SITE = "exercises"
export const PULSE_INTERVAL_MS = pulseIntervalMs
export const PULSE_JITTER = pulseJitter
export const PULSE_MIN_GAP_MS = pulseMinGapMs

export type Pulse = { Banners: string; Inbox: { Cursor: string; Unread: number } | null }
type Listener = (pulse: Pulse) => void
const loops = new Map<string, { loop: PulseLoop<Pulse>; listeners: number }>()

/** The pulse Banners version of an empty list (the first 16 hex of sha256 of nothing); a newer backend may send "". */
export const EMPTY_BANNERS_VERSION = "e3b0c44298fc1c14"

/** Whether a pulse Banners version stands for a non-empty list: only then is the list worth a request. */
export function hasBanners(version: string): boolean {
  return version !== "" && version !== EMPTY_BANNERS_VERSION
}

export function pulseQuery(event?: string): string {
  const query = new URLSearchParams({ site: PULSE_SITE })
  if (event) query.set("event", event)
  return `?${query.toString()}`
}

/** 30 s ± 20%. `random` is injectable for tests. */
export function nextDelay(random: () => number = Math.random): number {
  return pulseWait(random())
}

async function fetchPulse(event: string): Promise<Pulse | null> {
  const data = await apiGet<Pulse>(`/api/notifications/pulse${pulseQuery(event || undefined)}`, undefined, { required: false })
  return data && typeof data === "object" ? { Banners: String(data.Banners ?? ""), Inbox: data.Inbox ?? null } : null
}

/** Joins the tab's pulse loop (event = the event scope, if any). The last pulse is replayed at once. */
export function subscribePulse(listener: Listener, event?: string): () => void {
  const key = event ?? ""
  let held = loops.get(key)
  if (!held) {
    const loop = createPulseLoop<Pulse>({
      fetch: () => fetchPulse(key), restored: onServiceRestored, signedIn: (pulse) => !!pulse.Inbox,
      // The signals watch the account scope; an event's pulse is asked by its clock.
      signals: key ? undefined : () => accountSignals(apiOrigin, PULSE_SITE),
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

/** An immediate pulse outside the 5 s gap (after the user's own action); joins one in flight. */
export function pulseNow(event?: string): void {
  loops.get(event ?? "")?.loop.now(true)
}

/** The newest pulse the tab has seen for a scope. */
export function latestPulse(event?: string): Pulse | null {
  return loops.get(event ?? "")?.loop.latest() ?? null
}
