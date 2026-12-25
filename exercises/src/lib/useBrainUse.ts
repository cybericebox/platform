"use client"

import { useEffect, useState } from "react"
import { apiGet } from "@/api/client"
import { useRole } from "@/lib/useRole"

type Mine = { All?: { Active?: string[] | null; Inactive?: string[] | null } | null }

async function usable(): Promise<boolean> {
  const mine = await apiGet<Mine>("/api/access/me")
  if (![...(mine.All?.Active ?? []), ...(mine.All?.Inactive ?? [])].includes("brain.use")) return false
  return (await apiGet<{ Connected: boolean }>("/api/assistant/status")).Connected
}

/** Whether the person may work with Cyber Brain: it is connected and they hold its right. null: not known yet. */
export function useBrainUse(): boolean | null {
  const { identity } = useRole()
  const [state, setState] = useState<{ for: string; use: boolean } | null>(null)
  useEffect(() => {
    if (!identity) return
    let active = true
    usable()
      .then((use) => { if (active) setState({ for: identity, use }) })
      .catch(() => { if (active) setState({ for: identity, use: false }) })
    return () => { active = false }
  }, [identity])
  return state && state.for === identity ? state.use : null
}
