/**
 * solveCheck.ts — the check of a module by solving it: Cyber Brain works through its tasks as a participant, the platform
 * judges the answers. /api/exercises/:id/solve-check, for who may edit the module.
 */
import { apiGet, apiPost } from "@/api/client"

export type SolveOutcome = "solved" | "unsolved" | "locked" | "unchecked"
export type SolveStep = { Number: number; Label: string; Preview?: string }

export type SolveTask = {
  TaskID: string
  Name: string
  State: "pending" | "running" | "done"
  Outcome?: SolveOutcome
  /** Why it is unchecked, or what ended an unsolved one early: a key of exercises.solve.reason.*. */
  Reason?: string
  Seconds?: number
  Tokens?: number
  /** In the unit of the server of the models, which is not told; absent when it says none. */
  Cost?: number
  Steps?: SolveStep[]
}

export type SolveCheck = {
  ID: string
  State: "starting" | "running" | "closing" | "finished" | "failed" | "stopped"
  FailureReason?: string
  VersionID: string
  VariantID: string
  SessionID?: string
  CreatedAt: string
  FinishedAt?: string
  Tokens?: number
  Cost?: number
  Tasks: SolveTask[]
}

export type SolveView = {
  /** The reader may start a check here. */
  Available: boolean
  /** The module is not what was checked any more. */
  Changed: boolean
  Check: SolveCheck | null
}

export type SolveTarget = { versionId: string; variantId: string; /** The chat that made the module and is told how it went. */ sessionId?: string; tasks?: string[] }

const path = (exerciseId: string, tail = "") => `/api/exercises/${encodeURIComponent(exerciseId)}/solve-check${tail}`
const read = (raw: SolveView): SolveView => ({ Available: Boolean(raw?.Available), Changed: Boolean(raw?.Changed), Check: raw?.Check ? { ...raw.Check, Tasks: raw.Check.Tasks ?? [] } : null })

export const getSolveCheck = async (exerciseId: string): Promise<SolveView> => read(await apiGet<SolveView>(path(exerciseId)))

export const startSolveCheck = async (exerciseId: string, target: SolveTarget): Promise<SolveView> =>
  read(await apiPost<SolveView>(path(exerciseId), { VersionID: target.versionId, VariantID: target.variantId, SessionID: target.sessionId ?? "", Tasks: target.tasks ?? [] }))

export const stopSolveCheck = async (exerciseId: string): Promise<SolveView> => read(await apiPost<SolveView>(path(exerciseId, "/stop"), {}))

export const solveActive = (check: SolveCheck | null | undefined): boolean => check?.State === "starting" || check?.State === "running" || check?.State === "closing"
