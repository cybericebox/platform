"use client"

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { fetchMe, type Me } from "@/lib/auth"
import { ACCESS_REFUSED_EVENT, clearPageCache } from "@/lib/pageCache"
import { clearUserNameCache } from "@/lib/userNames"
import { isBackendUnreachable, onServiceRestored, reportServiceUnavailable } from "@/lib/serviceStatus"

export type Role = "user" | "admin_viewer" | "admin" | "super_admin"

// covers mirrors the backend rbac.covers: a held permission grants a required one
// when held is "*", exactly equal, or a dotted-prefix ancestor of required.
function covers(held: string, required: string): boolean {
  return held === "*" || held === required || required.startsWith(held + ".")
}

const RANK: Record<string, number> = { user: 0, admin_viewer: 1, admin: 2, super_admin: 3 }

// What was read is no longer this person's to see: signed out, another account, a lower role or a right taken away.
// A right that is added is no loss, so the page goes on and nothing typed in it is lost.
function loses(before: Me, after: Me | null): boolean {
  if (!after || after.ID !== before.ID) return true
  if (after.Role !== before.Role && !((RANK[after.Role] ?? -1) > (RANK[before.Role] ?? Number.MAX_SAFE_INTEGER))) return true
  const held = after.Permissions ?? []
  return (before.Permissions ?? []).some((required) => !held.some((right) => covers(right, required)))
}

// The session is checked again when the person comes back to the tab, at most this often.
export const RECHECK_AFTER_MS = 5_000

export interface RoleState {
  me: Me | null
  /** Changes on another account or a lost right: the shell starts the page over on it. */
  identity?: string
  role: Role | null
  isLoading: boolean
  /** The session check failed (5xx / network error): neither signed in nor signed out. */
  error: unknown
  /** Runs the session check again. */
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
  const [identity, setIdentity] = useState("")
  const runRef = useRef(0)
  const known = useRef<Me | null>(null)
  const losses = useRef(0)
  const checkedAt = useRef(0)

  const load = useCallback(() => {
    const run = ++runRef.current
    checkedAt.current = Date.now()
    void fetchMe()
      .then((m) => {
        if (run !== runRef.current) return
        // Cleared before the new state renders, so the pages that start over find nothing.
        if (known.current !== null && loses(known.current, m)) {
          losses.current += 1
          clearPageCache()
          clearUserNameCache()
        }
        known.current = m
        setIdentity(m ? `${m.ID}:${losses.current}` : "")
        setMe(m)
        setError(null)
        setIsLoading(false)
      })
      .catch((err: unknown) => {
        if (run !== runRef.current) return
        // A re-check of a known session that did not get through changes nothing on screen.
        if (known.current !== null) {
          if (isBackendUnreachable(err)) reportServiceUnavailable()
          return
        }
        setMe(null)
        // The backend cannot be reached: the service gate probes once after the grace period and shows its overlay, the loader stays, and the check re-runs when the gate sees the backend back.
        if (isBackendUnreachable(err)) { setError(null); reportServiceUnavailable(); return }
        setError(err ?? new Error("session check failed"))
        setIsLoading(false)
      })
  }, [])

  // "Try again": back to the loader while the check runs again.
  const retry = useCallback(() => { setIsLoading(true); load() }, [load])

  useEffect(() => {
    const runs = runRef
    load()
    const unsubscribe = onServiceRestored(load)
    const recheck = () => {
      if (document.hidden || known.current === null || Date.now() - checkedAt.current < RECHECK_AFTER_MS) return
      load()
    }
    window.addEventListener("focus", recheck)
    window.addEventListener(ACCESS_REFUSED_EVENT, recheck)
    document.addEventListener("visibilitychange", recheck)
    return () => {
      runs.current++
      unsubscribe()
      window.removeEventListener("focus", recheck)
      window.removeEventListener(ACCESS_REFUSED_EVENT, recheck)
      document.removeEventListener("visibilitychange", recheck)
    }
  }, [load])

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
