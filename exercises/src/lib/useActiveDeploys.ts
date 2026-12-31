/**
 * useActiveDeploys — the caller's active test deploys of one exercise, kept in
 * step across tabs: fetched on mount and on window focus, and polled while one
 * exists. A refetch never clears the list (no loader, no flash): the previous
 * items stay until the answer arrives, and a failed refetch keeps them too.
 */
import { useCallback, useEffect, useRef, useState } from "react"

import { listDeploys, type DeployListItem } from "@/api/exercises/deploy"
import { onLabsChanged } from "@/lib/labsChanged"

export const ACTIVE_DEPLOYS_POLL_MS = 15000
const RETURN_GAP_MS = 1000

/** `all` lists the user's running tests of every exercise (the navbar), otherwise those of `exerciseId`. */
export function useActiveDeploys(exerciseKey: string | null, all = false) {
  const exerciseId = all ? "*" : exerciseKey
  const [state, setState] = useState<{ exerciseId: string | null; items: DeployListItem[] }>({ exerciseId: null, items: [] })
  const items = state.exerciseId === exerciseId ? state.items : []
  const forgotten = useRef(new Set<string>())
  const sequence = useRef(0)
  // The first read failed and nothing is shown yet.
  const [failed, setFailed] = useState<unknown>(null)

  const refresh = useCallback(async () => {
    if (!exerciseId) return
    const mine = ++sequence.current
    try {
      const next = await listDeploys(all ? undefined : exerciseId)
      if (mine !== sequence.current) return
      forgotten.current = new Set([...forgotten.current].filter((id) => next.some((item) => item.DeployID === id)))
      setState({ exerciseId, items: next.filter((item) => !forgotten.current.has(item.DeployID)) })
      setFailed(null)
    } catch (cause) {
      if (mine === sequence.current) setFailed(cause)
      // Keep what is shown; the next tick or focus tries again.
    }
  }, [exerciseId, all])

  useEffect(() => {
    void refresh()
    // Coming back fires both focus and visibilitychange: one read for the two.
    let returnedAt = -Infinity
    const onReturn = () => {
      if (document.visibilityState !== "visible" || Date.now() - returnedAt < RETURN_GAP_MS) return
      returnedAt = Date.now()
      void refresh()
    }
    const unsubscribe = onLabsChanged(() => void refresh())
    window.addEventListener("focus", onReturn)
    document.addEventListener("visibilitychange", onReturn)
    return () => {
      unsubscribe()
      window.removeEventListener("focus", onReturn)
      document.removeEventListener("visibilitychange", onReturn)
    }
  }, [refresh])

  const active = items.length > 0
  useEffect(() => {
    if (!active) return
    // A hidden tab asks nothing; it reads again when it is looked at.
    const timer = setInterval(() => { if (!document.hidden) void refresh() }, ACTIVE_DEPLOYS_POLL_MS)
    return () => clearInterval(timer)
  }, [active, refresh])

  /** Hide a deploy that is being torn down until the server stops listing it. */
  const forget = useCallback((id: string) => {
    forgotten.current.add(id)
    setState((current) => ({ ...current, items: current.items.filter((item) => item.DeployID !== id) }))
  }, [])

  const loaded = state.exerciseId === exerciseId && exerciseId !== null
  return { items, refresh, forget, loaded, error: loaded ? null : failed }
}
