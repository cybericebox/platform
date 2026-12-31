"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { accountSignals } from "@ui/signals/account"
import { ApiError } from "@/api/client"
import { getSolveCheck, solveActive, startSolveCheck, stopSolveCheck, type SolveTarget, type SolveView } from "@/api/exercises/solveCheck"
import { apiOrigin } from "@/lib/origins"
import { PULSE_SITE } from "@/lib/pulse"

/** How often a check that goes on is read while no signal tells of it, and while the signals do (in case one was lost). */
const POLL_MS = 5000
const SAFETY_MS = 60_000

export type SolveCheckRead = {
  view: SolveView | null
  failed: unknown
  retry: () => void
  start: (target: SolveTarget) => Promise<void>
  stop: () => Promise<void>
}

/** The check of one module; null asks for nothing. A refusal (403, 404) shows nothing at all. */
export function useSolveCheck(exerciseId: string | null): SolveCheckRead {
  const [read, setRead] = useState<{ id: string; view: SolveView | null; failed: unknown } | null>(null)
  const current = read && read.id === exerciseId ? read : null
  // Only the newest answer counts: a read that was on its way when a check was started or stopped is not shown.
  const turn = useRef(0)
  const load = useCallback((id: string) => {
    const mine = ++turn.current
    return Promise.resolve().then(() => getSolveCheck(id)).then(
      (view) => { if (turn.current === mine) setRead({ id, view, failed: null }) },
      (error) => {
        if (turn.current !== mine) return
        const refused = error instanceof ApiError && (error.status === 403 || error.status === 404)
        // What is shown stays when a repeated read fails.
        setRead((was) => was?.id === id && was.view && !refused ? was : { id, view: null, failed: refused ? null : error })
      })
  }, [])
  useEffect(() => {
    if (!exerciseId) return
    void load(exerciseId)
    return () => { turn.current += 1 }
  }, [exerciseId, load])

  const active = solveActive(current?.view?.Check)
  const [live, setLive] = useState(false)
  useEffect(() => {
    if (!exerciseId || !active) return
    const leave = accountSignals(apiOrigin, PULSE_SITE)?.watch("checks", { changed: () => void load(exerciseId), live: setLive })
    return () => { leave?.(); setLive(false) }
  }, [exerciseId, active, load])
  useEffect(() => {
    if (!exerciseId || !active) return
    const timer = window.setInterval(() => { if (document.visibilityState !== "hidden") void load(exerciseId) }, live ? SAFETY_MS : POLL_MS)
    return () => window.clearInterval(timer)
  }, [exerciseId, active, live, load])

  const change = async (call: (id: string) => Promise<SolveView>) => {
    if (!exerciseId) return
    const view = await call(exerciseId)
    turn.current += 1
    setRead({ id: exerciseId, view, failed: null })
  }
  return {
    view: current?.view ?? null, failed: current?.failed ?? null,
    retry: () => { if (exerciseId) { setRead(null); void load(exerciseId) } },
    start: (target) => change((id) => startSolveCheck(id, target)),
    stop: () => change(stopSolveCheck),
  }
}
