"use client"

import { createContext, useContext, useEffect, useMemo, useState } from "react"
import { usePathname } from "next/navigation"

import type { DeployListItem } from "@/api/exercises/deploy"
import { RunningLabsDialog } from "@/components/exercises/RunningLabsDialog"
import { useActiveDeploys } from "@/lib/useActiveDeploys"
import { useExerciseAccess } from "./AccessContext"

export type MyLabs = {
  /** The person may test modules: the menu has «My stands». */
  may: boolean
  /** The labs, the ones whose time ran out included; a run without a lab is not one. */
  items: DeployListItem[]
  /** Running or starting. */
  count: number
  open: () => void
}

const Context = createContext<MyLabs>({ may: false, items: [], count: 0, open: () => undefined })

export const useMyLabs = () => useContext(Context)

/** One list of the person's labs for the menu, the bar and the catalog, and its window. */
export function MyLabsProvider({ children }: { children: React.ReactNode }) {
  const { access } = useExerciseAccess()
  const may = !!access && (access.IsAdmin || access.CanCreateCatalog || access.HasModuleGrants || !!access.Events?.some((event) => event.CanWrite))
  const { items: deploys, refresh, forget, loaded, error } = useActiveDeploys(null, may)
  const items = useMemo(() => deploys.filter((item) => item.Kind !== "static"), [deploys])
  // A test may have been started or ended on another page: look again whenever the page changes.
  const pathname = usePathname()
  useEffect(() => { void refresh() }, [pathname, refresh])
  const [shown, setShown] = useState(false)
  const value = useMemo<MyLabs>(() => ({
    may, items, count: items.filter((item) => !item.Expired).length,
    open: () => { void refresh(); setShown(true) },
  }), [may, items, refresh])
  return <Context.Provider value={value}>
    {children}
    {may && shown && <RunningLabsDialog open items={items} loading={!loaded && !error} error={error} onRetry={() => void refresh()}
      onExpired={() => void refresh()} onClose={() => setShown(false)}
      onEnded={(id) => { forget(id); setTimeout(() => void refresh(), 1500) }} />}
  </Context.Provider>
}
