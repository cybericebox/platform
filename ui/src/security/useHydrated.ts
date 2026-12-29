"use client"

import { useSyncExternalStore } from "react"

const never = () => () => {}

/** False in the server HTML and while it is being taken over: until then a button cannot do what it says. */
export function useHydrated(): boolean {
  return useSyncExternalStore(never, () => true, () => false)
}
