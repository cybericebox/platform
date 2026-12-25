"use client"
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { getMyAccess, getRights, listRoles, type AccessRole, type Mine, type RightInfo } from "@/api/access"
import { assignableRoles, canManageAccount } from "@/lib/assignableRoles"
import { givenOnEverything, mayGive } from "@/lib/accessModel"
import { needSecondFactor } from "@/lib/secondFactorNeeded"
import { useRole } from "@/lib/useRole"

// What the signed-in person holds by the new access model. A server without it answers 404: then the status is «old»
// and the panel keeps deciding by the role and permissions of /auth/me.
export type AccessStatus = "loading" | "old" | "ready" | "error"

export interface AccessState {
  status: AccessStatus
  mine: Mine | null
  rights: RightInfo[]
  /** The roles of the platform; empty without the right to see them. */
  roles: AccessRole[]
  /** Rights held on everything, the sleeping ones (no second factor yet) included: the server asks for the factor. */
  held: ReadonlySet<string>
  has: (right: string) => boolean
  /** Runs what the person asked for; a right that sleeps without a second factor says so instead. */
  act: (right: string, run: () => void) => void
  reload: () => void
}

const nothing: ReadonlySet<string> = new Set()
const AccessContext = createContext<AccessState>({ status: "old", mine: null, rights: [], roles: [], held: nothing, has: () => false, act: (_, run) => run(), reload: () => {} })

export function AccessProvider({ children }: { children: React.ReactNode }) {
  const { identity } = useRole()
  const [state, setState] = useState<{ for: string; status: AccessStatus; mine: Mine | null; rights: RightInfo[]; roles: AccessRole[] }>(
    { for: "", status: "loading", mine: null, rights: [], roles: [] })
  const [tick, setTick] = useState(0)
  const run = useRef(0)

  useEffect(() => {
    if (!identity) return
    const current = ++run.current
    void (async () => {
      try {
        const mine = await getMyAccess()
        const seesRoles = [...mine.All.Active, ...mine.All.Inactive].includes("roles.view")
        const [rights, roles] = await Promise.all([getRights(), seesRoles ? listRoles().catch(() => []) : Promise.resolve([])])
        if (current === run.current) setState({ for: identity, status: "ready", mine, rights, roles })
      } catch (error) {
        if (current !== run.current) return
        const old = (error as { status?: number } | null)?.status === 404
        // A refresh that did not get through keeps what is shown.
        setState((shown) => shown.status === "ready" && shown.for === identity ? shown : { for: identity, status: old ? "old" : "error", mine: null, rights: [], roles: [] })
      }
    })()
  }, [identity, tick])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  const value = useMemo<AccessState>(() => {
    const own = state.for === identity && identity !== ""
    const mine = own ? state.mine : null
    const held = mine ? new Set([...mine.All.Active, ...mine.All.Inactive]) : nothing
    return { status: own ? state.status : "loading", mine, rights: own ? state.rights : [], roles: own ? state.roles : [], held, has: (right) => held.has(right), reload,
      act: (right, run) => { if (mine?.All.Inactive.includes(right)) needSecondFactor(); else run() } }
  }, [state, identity, reload])

  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>
}

export const useAccess = () => useContext(AccessContext)

/**
 * Whether the person may act on an account (block, delete, end sessions, change its roles). By the new model: only when
 * they hold everything that account holds; a role they cannot see is left to the server. Older servers rank the roles.
 */
export function useManagesAccounts(): (account: { Role: string; Roles?: string[] }) => boolean {
  const { status, held, rights, roles } = useAccess()
  const { role } = useRole()
  return useCallback((account) => status !== "ready" ? canManageAccount(role, account.Role)
    : (account.Roles ?? []).every((key) => {
      const found = roles.find((r) => r.Key === key)
      return !found || mayGive(found, held, rights)
    }), [status, held, rights, roles, role])
}

/**
 * The platform roles the person may give with an invitation, «user» (no role) last. By the new model: any role whose
 * every right they hold. Older servers rank the roles.
 */
export function useAssignableRoles(): string[] {
  const { status, held, rights, roles } = useAccess()
  const { can, role } = useRole()
  return useMemo(() => status === "ready"
    ? [...roles.filter((r) => r.Kind === "platform" && givenOnEverything(r) && mayGive(r, held, rights)).map((r) => r.Key), "user"]
    : assignableRoles(can, role), [status, held, rights, roles, can, role])
}
