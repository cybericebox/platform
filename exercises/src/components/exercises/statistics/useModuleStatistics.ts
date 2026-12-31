"use client"

import { useEffect, useState } from "react"
import { ApiError } from "@/api/client"
import { getModuleStatistics, type ModuleStatistics } from "@/api/exercises/statistics"

export type StatisticsRead = { id: string | null; data: ModuleStatistics | null; failed: unknown; retry: () => void }

/** Read once per module. A refusal or no such thing to read (403, 404) shows nothing at all; a real failure says so. */
export function useModuleStatistics(moduleId: string | null): StatisticsRead {
  const [read, setRead] = useState<{ id: string; data: ModuleStatistics | null; failed: unknown } | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!moduleId) return
    let live = true
    Promise.resolve().then(() => getModuleStatistics(moduleId)).then(
      (data) => { if (live) setRead({ id: moduleId, data: data ?? null, failed: null }) },
      (error) => { if (live) setRead({ id: moduleId, data: null, failed: error instanceof ApiError && (error.status === 403 || error.status === 404) ? null : error }) })
    return () => { live = false }
  }, [moduleId, attempt])
  const current = read && read.id === moduleId ? read : null
  return { id: moduleId, data: current?.data ?? null, failed: current?.failed ?? null, retry: () => { setRead(null); setAttempt((n) => n + 1) } }
}
