/**
 * statistics.ts — how a module did in events. GET /api/exercises/:id/statistics, for who may see where it is used.
 * Hidden teams and the demonstration are never counted (the server's rule).
 */
import { apiGet } from "@/api/client"

export type TaskStatistics = {
  Name: string
  /** False while fewer than 5 teams are counted: the figures are then not told. */
  Shown: boolean
  Teams: number
  Solved: number
  Attempts: number
  Hinted: number
  MedianSolveSeconds: number | null
}

export type ModuleStatistics = {
  Events: number
  Teams: number
  /** Teams that solved every task, of how many; null while fewer than 5 teams are counted. */
  SolvedAll?: number | null
  SolvedAllOf?: number | null
  LastUsedAt: string | null
  Tasks: TaskStatistics[]
  /** Only the events the reader may see; the rest are counted in OtherEvents. */
  EventList: { ID: string; Name: string; StartAt: string | null }[]
  OtherEvents: number
}

export async function getModuleStatistics(exerciseId: string): Promise<ModuleStatistics> {
  const raw = await apiGet<ModuleStatistics>(`/api/exercises/${encodeURIComponent(exerciseId)}/statistics`)
  return { ...raw, Tasks: raw.Tasks ?? [], EventList: raw.EventList ?? [] }
}
