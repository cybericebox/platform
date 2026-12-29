"use client"

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { getExerciseAccess, losesAccess, type ExerciseAccess } from "@/api/exercises/access"
import { resolveEventId, resolveReturnContext } from "@/lib/returnContext"
import { onServiceRestored } from "@/lib/serviceStatus"
import { ACCESS_REFUSED_EVENT, clearPageCache } from "@/lib/pageCache"
import { RECHECK_AFTER_MS } from "@/lib/useRole"

/** error: the rights could not be read (5xx, network); retry reads them again. version changes when the person loses some. */
export type AccessState = { access: ExerciseAccess | null; loading: boolean; error?: unknown; retry?: () => void; version?: number }

// Default (no provider, e.g. isolated page tests): rights unknown → RBAC fallback.
const Context = createContext<AccessState>({ access: null, loading: false })

/**
 * Loads GET /exercises/access once per session, again after an outage, and checks it again when the person comes back
 * to the tab or a request is refused: an event's rights change without the account changing. A first failure is an
 * error with a retry, never a guess: without its rights an event manager would see “No access” while the service
 * only did not answer. A failed re-check changes nothing on screen.
 */
export function AccessProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AccessState>({ access: null, loading: true, version: 0 })
  const [attempt, setAttempt] = useState(0)
  const known = useRef<ExerciseAccess | null>(null)
  const retry = useCallback(() => {
    setState((previous) => ({ access: null, loading: true, version: previous.version }))
    setAttempt((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    let checkedAt = 0
    const load = () => {
      checkedAt = Date.now()
      const search = new URLSearchParams(window.location.search)
      getExerciseAccess(resolveEventId(search, resolveReturnContext(search)))
        .then((access) => {
          if (cancelled) return
          // The same rights keep the same object: nothing that depends on them is read again for a look at the tab.
          if (known.current !== null && JSON.stringify(known.current) === JSON.stringify(access)) return
          // Only a loss starts the page over: a new event or a new name must not cost what is typed in an open editor.
          const lost = known.current !== null && losesAccess(known.current, access)
          // Cleared before the new state renders: what was read with the lost rights is not shown again.
          if (lost) clearPageCache()
          known.current = access
          setState((previous) => ({ access, loading: false, version: (previous.version ?? 0) + (lost ? 1 : 0) }))
        })
        .catch((error: unknown) => {
          if (cancelled || known.current !== null) return
          setState((previous) => ({ access: null, loading: false, error, version: previous.version }))
        })
    }
    load()
    const unsubscribe = onServiceRestored(load)
    const recheck = () => {
      if (document.hidden || known.current === null || Date.now() - checkedAt < RECHECK_AFTER_MS) return
      load()
    }
    window.addEventListener("focus", recheck)
    window.addEventListener(ACCESS_REFUSED_EVENT, recheck)
    document.addEventListener("visibilitychange", recheck)
    return () => {
      cancelled = true
      unsubscribe()
      window.removeEventListener("focus", recheck)
      window.removeEventListener(ACCESS_REFUSED_EVENT, recheck)
      document.removeEventListener("visibilitychange", recheck)
    }
  }, [attempt])

  return <Context.Provider value={{ ...state, retry }}>{children}</Context.Provider>
}

export function useExerciseAccess(): AccessState {
  return useContext(Context)
}
