// One pulse loop per tab, shared by the banner bar and the inbox button (the shared loop of ui/).
import { createPulseLoop as createLoop, pulseIntervalMs, pulseJitter, pulseMinGapMs, pulseWait, type PulseOptions } from "@ui/signals/pulseLoop"
import { accountSignals } from "@ui/signals/account"
import { fetchPulse, type Pulse } from "@/api/notifications/pulse"
import { apiOrigin } from "@/lib/origins"
import { onServiceRestored } from "@/lib/serviceStatus"

export const PULSE_INTERVAL_MS = pulseIntervalMs
export const PULSE_JITTER = pulseJitter
export const PULSE_MIN_GAP_MS = pulseMinGapMs

/** 30 s ± 20 %. */
export function pulseDelay(random: () => number = Math.random): number {
  return pulseWait(random())
}

export type PulseListener = (pulse: Pulse) => void

export type PulseLoop = {
  /** The listener gets the latest known pulse at once (if any) and every later one. The loop runs while it has listeners. */
  subscribe(listener: PulseListener): () => void
  /** An immediate pulse. `force` skips the 5 s gap (a user action or a restored API). */
  pulseNow(force?: boolean): void
}

export function createPulseLoop(fetchOnce: () => Promise<Pulse>, signals?: PulseOptions<Pulse>["signals"]): PulseLoop {
  const loop = createLoop<Pulse>({ fetch: fetchOnce, restored: onServiceRestored, signals, signedIn: (pulse) => !!pulse.Inbox })
  return { subscribe: loop.subscribe, pulseNow: loop.now }
}

const loops = new Map<string, PulseLoop>()

/** The shared loop of this tab for a scope (the platform, or one event). */
export function getPulseLoop(event?: string): PulseLoop {
  const key = event ?? ""
  let loop = loops.get(key)
  if (!loop) {
    // The signals watch the platform scope; an event's pulse is asked by its clock.
    loop = createPulseLoop(() => fetchPulse(event), event ? undefined : () => accountSignals(apiOrigin, "admin"))
    loops.set(key, loop)
  }
  return loop
}
