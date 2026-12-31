"use client"

import { createContext, useContext } from "react"
import type { PlatformPeriod } from "./usePlatformPeriod"

// What SectionPage shares with the resources rendered inside it.
export type SectionContextValue = {
  period: PlatformPeriod
  reportUpdated: (at: number) => void
  /** A quiet refresh that failed keeps the old numbers: the live sign says the connection is lost. */
  reportFailed: () => void
  reportForbidden: (forbidden: boolean) => void
}

export const SectionContext = createContext<SectionContextValue | null>(null)

/** The period of the enclosing SectionPage. */
export function useSectionContext(): SectionContextValue {
  const ctx = useContext(SectionContext)
  if (!ctx) throw new Error("useSectionContext must be used inside SectionPage")
  return ctx
}
