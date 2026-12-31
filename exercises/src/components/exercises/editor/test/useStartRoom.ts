"use client"

import { useEffect, useState } from "react"

import { getExerciseCapabilities, type ResourcesConfig } from "@/api/exercises/capabilities"
import { getRoom, type NeverFits } from "@/api/exercises/testLabs"
import type { TestSize } from "@/lib/noTestLabRoom"

/** Null for a static variant; else how its size is counted against the platform's presets. */
export type SizeOf = (variant: number) => ((config: ResourcesConfig) => TestSize) | null

export type StartRoom =
  | { state: "checking" }
  /** Room now, or unknown: the server decides at the start. */
  | { state: "free" }
  /** No room now; `starts` are the free quarter hours a booking may start at. */
  | { state: "busy"; starts: readonly string[]; target: TestSize }
  /** It can never start: waiting and booking do not help. */
  | { state: "never"; why: NeverFits; target: TestSize }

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
      done(room.Available ? { state: "free" } : room.Never ? { state: "never", why: room.Never, target } : { state: "busy", starts: room.Starts ?? [], target })
    }).catch(() => done({ state: "free" }))
    return () => { cancelled = true }
  }, [variant, minutes, sizeOf])
  if (!sizeOf?.(variant)) return { state: "free" }
  return answer?.key === key ? answer.room : { state: "checking" }
}
