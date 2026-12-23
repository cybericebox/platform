"use client"

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { fetchMe, type Me } from "@/lib/auth"
import { ACCESS_REFUSED_EVENT, clearPageCache } from "@/lib/pageCache"
import { isBackendUnreachable, onServiceRestored, reportServiceUnavailable } from "@/lib/serviceStatus"

export type Role = "user" | "admin_viewer" | "admin" | "super_admin"

// covers mirrors the backend rbac.covers: a held permission grants a required one
// when held is "*", exactly equal, or a dotted-prefix ancestor of required.
function covers(held: string, required: string): boolean {
  return held === "*" || held === required || required.startsWith(held + ".")
}

// Who is signed in and with which rights: what was read belongs to exactly this.
const identityOf = (me: Me) => JSON.stringify([me.ID, me.Role, [...(me.Permissions ?? [])].sort()])

// The session is checked again when the person comes back to the tab, at most this often.
export const RECHECK_AFTER_MS = 5_000

export interface RoleState {
  me: Me | null
  /** Changes with the account or its rights: the shell starts the page over on it. */
  identity?: string
  role: Role | null
  isLoading: boolean
  /** The session check failed (5xx, network): neither signed in nor anonymous. `retry` runs it again. */
  error: unknown
  retry: () => void
  permissions: string[]
  can: (required: string) => boolean
}

const RoleContext = createContext<RoleState>({
  me: null,
  role: null,
  isLoading: true,
  error: null,
  retry: () => {},
  permissions: [],
  can: () => false,
})

const noPermissions: string[] = []

export function RoleProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  const [identity, setIdentity] = useState("")
  const known = useRef<string | null>(null)

  useEffect(() => {
    let cancelled = false
    let checkedAt = 0
    const load = () => {
      checkedAt = Date.now()
      void fetchMe()
        .then((m) => {
          if (cancelled) return
          const next = m ? identityOf(m) : null
          // Signed out, another account or other rights: nothing read for the previous one may be shown again.
          // Cleared before the new state renders, so the pages that start over find nothing.
          if (known.current !== null && known.current !== next) clearPageCache()
          known.current = next
          setIdentity(next ?? "")
          setMe(m)
          setError(null)
          setIsLoading(false)
        })
        // A failed check must not leave the app on the loader: the shell shows the error page.
        .catch((e: unknown) => {
          if (cancelled) return
          // A re-check of a known session that did not get through changes nothing on screen.
          if (known.current !== null) {
            if (isBackendUnreachable(e)) reportServiceUnavailable()
            return
          }
          // The backend cannot be reached: the service gate probes once after the grace period and shows its overlay, the loader stays, and the check re-runs when the gate sees the backend back.
          if (isBackendUnreachable(e)) { setError(null); setMe(null); reportServiceUnavailable(); return }
          setError(e ?? new Error("session check failed"))
          setIsLoading(false)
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

  const retry = useCallback(() => {
    setError(null)
    setIsLoading(true)
    setAttempt((n) => n + 1)
  }, [])

  const role = (me?.Role as Role | undefined) ?? null
  const permissions = me?.Permissions ?? noPermissions
  const can = useCallback(
    (required: string) => permissions.some((h) => covers(h, required)),
    [permissions],
  )

  return (
    <RoleContext.Provider value={{ me, identity, role, isLoading, error, retry, permissions, can }}>
      {children}
    </RoleContext.Provider>
  )
}

export function useRole(): RoleState {
  return useContext(RoleContext)
}
