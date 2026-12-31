"use client"
import { useCallback, useState } from "react"
import { countPendingRequests } from "@/api/resourceRequests"
import { usePolling } from "@/lib/usePolling"

/** The requests for resources that wait for a decision, for the menu badge; polled quietly, a failure shows nothing. */
export function usePendingRequests(enabled: boolean): number {
  const [pending, setPending] = useState(0)
  const load = useCallback(async () => {
    try { setPending((await countPendingRequests()) ?? 0) } catch { /* the badge keeps its last value */ }
  }, [])
  usePolling(load, enabled, 60_000)
  return pending
}
