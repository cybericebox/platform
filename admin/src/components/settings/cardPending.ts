"use client"

import { createContext, useContext, useId, useLayoutEffect } from "react"

/** How a card of a settings page tells the page it has no data yet. */
export const CardPendingContext = createContext<((id: string, pending: boolean) => void) | null>(null)

export function useCardPending(pending: boolean) {
  const tell = useContext(CardPendingContext)
  const id = useId()
  useLayoutEffect(() => {
    if (!tell) return
    tell(id, pending)
    return () => tell(id, false)
  }, [tell, id, pending])
}
