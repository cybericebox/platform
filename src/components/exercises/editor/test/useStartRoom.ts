"use client"

import { useEffect, useState } from "react"

import { getExerciseCapabilities, type ResourcesConfig } from "@/api/exercises/capabilities"
import { getRoom, type Amount } from "@/api/exercises/testLabs"
import { BOOKING_OFFER_DAYS } from "@/lib/bookingLimits"

/** What a test of one variant takes; null for a static one, which takes no room. */
export type TestSize = { size: Amount; largestDevice: Amount }

/** Null for a static variant; else how its size is counted against the platform's presets. */
export type SizeOf = (variant: number) => ((config: ResourcesConfig) => TestSize) | null

export type StartRoom =
  | { state: "checking" }
  /** Room now, or unknown: the server decides at the start. */
  | { state: "free" }
  /** No room now; `from` is the nearest free start within the booking horizon, null when there is none. */
  | { state: "busy"; from: string | null; target: TestSize }

const DAY_MS = 24 * 60 * 60 * 1000

/** A window further than the booking horizon is not offered. */
export const withinHorizon = (from: string | null) => from && new Date(from).getTime() <= Date.now() + BOOKING_OFFER_DAYS * DAY_MS ? from : null

export function useStartRoom(variant: number, minutes: number, sizeOf?: SizeOf): StartRoom {
  const key = `${variant}:${minutes}`
  const [answer, setAnswer] = useState<{ key: string; room: StartRoom } | null>(null)
  useEffect(() => {
    const count = sizeOf?.(variant)
    if (!count) return
    let cancelled = false
    const done = (room: StartRoom) => { if (!cancelled) setAnswer({ key: `${variant}:${minutes}`, room }) }
    void getExerciseCapabilities().then(async (caps) => {
      const target = count(caps.Resources)
      const room = await getRoom(target.size, target.largestDevice, minutes || undefined)
      done(room.Available ? { state: "free" } : { state: "busy", from: withinHorizon(room.NearestFrom), target })
    }).catch(() => done({ state: "free" }))
    return () => { cancelled = true }
  }, [variant, minutes, sizeOf])
  if (!sizeOf?.(variant)) return { state: "free" }
  return answer?.key === key ? answer.room : { state: "checking" }
}
