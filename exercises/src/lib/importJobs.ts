/**
 * importJobs.ts — the background imports of this browser.
 *
 * A task archive that names image files is imported by a server job. The dialog only starts it (startImport) and
 * hands the job id here: this module polls the job on its own, so closing the dialog or leaving the page changes
 * nothing. The ids are kept in localStorage, so a reload resumes the polls.
 *
 * - the row of the catalog table (ImportRows) shows each followed import;
 * - done: a toast, the handlers of onImportsDone run (the catalog reloads), the id is forgotten at once;
 * - failed: a toast (when the failure was seen live) and the job stays until dismissImportJob, so the indicator can
 *   offer “Details” and a reload still shows it.
 */
import { useLang } from "@/i18n/useT"
import { useEffect, useSyncExternalStore } from "react"
import { ApiError } from "@/api/client"
import { getImportJob, isPassing, listRunningImports, JOB_POLL_MS, type ImportJobStatus } from "@/api/exercises/archiveJobs"
import { toast } from "@/components/ui/toast"
import { t } from "@/i18n/t"
import { publishWarningText } from "@/lib/publishWarningText"
import type { Exercise } from "@/api/exercises/catalog"

export const IMPORT_JOBS_KEY = "exercises.importJobs"

export type TrackedImport = ImportJobStatus & { jobID: string }

const jobs = new Map<string, TrackedImport>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
// Polls that failed in a row (a passing error) and polls with no progress, per job: the wait between polls grows.
const failures = new Map<string, number>()
const idle = new Map<string, { progress: string; count: number }>()
// Jobs whose running state this tab has seen: only their end is announced with a failure toast.
const seenRunning = new Set<string>()
const listeners = new Set<() => void>()
// Jobs a dialog is showing: a done one stays until that dialog has read it, otherwise it goes at once.
const watched = new Map<string, number>()
const doneHandlers = new Set<(exercises: Exercise[]) => void>()
let snapshot: TrackedImport[] = []
let restored = false
let actor: string | null | undefined
let sessionGeneration = 0
const retained = new Set<string>()
const initiated = new Map<string, (job: TrackedImport) => void>()
const storageKey = () => actor === undefined ? IMPORT_JOBS_KEY : `${IMPORT_JOBS_KEY}:${actor ?? "anonymous"}`

/** A client lifetime generation, in addition to actor ID; never a claimed server session identity. */
export function setImportActor(next: string | null) {
  if (actor === next) return
  sessionGeneration += 1
  timers.forEach(clearTimeout)
  timers.clear(); failures.clear(); idle.clear(); jobs.clear(); seenRunning.clear(); watched.clear(); initiated.clear(); retained.clear()
  actor = next; restored = false; emit()
}
export function importInitiationScope() { return { actor, generation: sessionGeneration } }
export function isImportInitiationCurrent(scope: ReturnType<typeof importInitiationScope>) {
  return scope.actor === actor && scope.generation === sessionGeneration
}
export function initiateImportJob(jobID: string, onTerminal: (job: TrackedImport) => void, retainResults = false) {
  if (retainResults) retained.add(jobID)
  initiated.set(jobID, onTerminal)
  trackImportJob(jobID)
}

const EMPTY: TrackedImport[] = []
const EMPTY_STATUS: ImportJobStatus = {
  state: "running", stage: "unpacking", imagesDone: 0, imagesTotal: 0, tasksDone: 0, tasksTotal: 0, bytesPushed: 0, bytesTotal: 0, exercises: [],
}

function emit() {
  snapshot = [...jobs.values()]
  listeners.forEach((listener) => listener())
}

function readStored(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey()) ?? "[]")
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

// Running and failed jobs are kept; a finished one is not.
function persist() {
  try {
    const ids = [...jobs.values()].filter((job) => (job.state !== "done" || retained.has(job.jobID))).map((job) => job.jobID)
    localStorage.setItem(`${storageKey()}:results`, JSON.stringify([...retained]))
    if (ids.length > 0) localStorage.setItem(storageKey(), JSON.stringify(ids))
    else localStorage.removeItem(storageKey())
  } catch { /* A browser without storage still follows the job; it just cannot resume after a reload. */ }
}

/** After this many failed polls in a row the job is shown as unreachable instead of being asked forever. */
export const MAX_POLL_FAILURES = 20
/** The longest wait between two polls. */
export const MAX_POLL_DELAY_MS = 30_000

/** The wait after a failed poll: doubling from the poll interval, up to the cap. */
export function failureDelay(count: number, base = JOB_POLL_MS): number {
  return Math.min(MAX_POLL_DELAY_MS, base * 2 ** Math.max(0, count - 1))
}

/** The wait between polls of a running job: the poll interval while it moves, growing once it shows no progress. */
export function idleDelay(count: number, base = JOB_POLL_MS): number {
  return count < 10 ? base : Math.min(MAX_POLL_DELAY_MS, base * (count - 8))
}

function progressOf(status: ImportJobStatus): string {
  return [status.stage, status.imagesDone, status.tasksDone, status.bytesPushed].join(":")
}

function schedule(jobID: string, delay: number) {
  clearTimeout(timers.get(jobID))
  timers.set(jobID, setTimeout(() => void poll(jobID), delay))
}

function forget(jobID: string) {
  clearTimeout(timers.get(jobID))
  timers.delete(jobID)
  failures.delete(jobID)
  idle.delete(jobID)
  seenRunning.delete(jobID)
  jobs.delete(jobID)
  retained.delete(jobID)
  persist()
  emit()
}

async function poll(jobID: string) {
  const generation = sessionGeneration
  timers.delete(jobID)
  if (generation !== sessionGeneration || !jobs.has(jobID)) return
  let status: ImportJobStatus
  try {
    status = await getImportJob(jobID)
  } catch (error) {
    if (generation !== sessionGeneration || !jobs.has(jobID)) return
    if (isPassing(error)) {
      const count = (failures.get(jobID) ?? 0) + 1
      failures.set(jobID, count)
      if (count < MAX_POLL_FAILURES) return schedule(jobID, failureDelay(count))
    }
    // A job that is gone (another account's, or removed): nothing to follow.
    if (error instanceof ApiError && error.status === 404) return forget(jobID)
    status = { ...EMPTY_STATUS, state: "failed", stage: "failed", error: error instanceof ApiError ? error : new ApiError(500, null) }
  }
  if (generation !== sessionGeneration || !jobs.has(jobID)) return
  if (status.state !== "failed" || !status.error || status.error.status !== 0) failures.delete(jobID)
  const live = seenRunning.has(jobID)
  jobs.set(jobID, { jobID, ...status })
  if (status.state === "running") {
    seenRunning.add(jobID)
    const progress = progressOf(status)
    const before = idle.get(jobID)
    const count = before && before.progress === progress ? before.count + 1 : 0
    idle.set(jobID, { progress, count })
    schedule(jobID, idleDelay(count))
  } else {
    seenRunning.delete(jobID)
    const terminal = initiated.get(jobID)
    initiated.delete(jobID)
    terminal?.({ jobID, ...status })
    persist()
    if (status.state === "done") {
      toast.success(t("admin.exImport.done", { count: status.exercises.length }))
      // A dialog that shows this job lists its warnings in the result; otherwise each is a warning toast.
      if (!watched.has(jobID)) for (const warning of status.warnings ?? []) toast.warning(publishWarningText(warning))
      doneHandlers.forEach((handler) => handler(status.exercises))
      if (!watched.has(jobID) && !retained.has(jobID)) return forget(jobID)
    } else if (live) {
      toast.error(t("admin.exImport.failed"))
    }
  }
  emit()
}

/** Follows a started import: polls it until it ends, whatever happens to the dialog. */
export function trackImportJob(jobID: string, firstPollIn = JOB_POLL_MS) {
  if (jobs.has(jobID)) return
  jobs.set(jobID, { jobID, ...EMPTY_STATUS })
  persist()
  emit()
  schedule(jobID, firstPollIn)
}

/**
 * Picks up the imports a reload interrupted; once per page load: the ids kept in localStorage, and the running
 * imports the server lists for the user (another device, cleared storage). A failed list is not an error here.
 */
export function restoreImportJobs() {
  if (restored) return
  restored = true
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(`${storageKey()}:results`) ?? "[]")
    if (Array.isArray(ids)) for (const id of ids) if (typeof id === "string") retained.add(id)
  } catch { /* damaged optional result retention */ }
  for (const jobID of readStored()) trackImportJob(jobID, 0)
  const generation = sessionGeneration
  if (actor === null) return
  listRunningImports().then((ids) => { if (generation !== sessionGeneration) return; for (const jobID of ids) trackImportJob(jobID, 0) }).catch(() => undefined)
}

/** Stops showing a finished or failed import. */
export function dismissImportJob(jobID: string) {
  const job = jobs.get(jobID)
  if (job && job.state === "running") return
  forget(jobID)
}

/** Runs when a background import is done; the handler gets the created tasks. */
export function onImportsDone(handler: (exercises: Exercise[]) => void): () => void {
  doneHandlers.add(handler)
  return () => { doneHandlers.delete(handler) }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** All imports this browser follows (running, and failed until dismissed; a done one only until it is read). */
export function useImportJobs(): TrackedImport[] {
  useLang()
  const all = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY)
  useEffect(() => { restoreImportJobs() }, [all])
  return all
}

/** One import a dialog is showing (it keeps a finished job until the dialog dismisses it), or undefined when it is not followed. */
export function useImportJob(jobID: string | null): TrackedImport | undefined {
  const all = useImportJobs()
  useEffect(() => {
    if (!jobID) return
    watched.set(jobID, (watched.get(jobID) ?? 0) + 1)
    return () => {
      const left = (watched.get(jobID) ?? 1) - 1
      if (left > 0) watched.set(jobID, left)
      else watched.delete(jobID)
      // The dialog went away with the job already over: nothing reads it any more.
      if (left === 0 && !retained.has(jobID) && jobs.get(jobID)?.state === "done") forget(jobID)
    }
  }, [jobID])
  return jobID ? all.find((job) => job.jobID === jobID) : undefined
}

/** Test seam: forget everything, including the once-per-load restore. */
export function resetImportJobsForTests() {
  timers.forEach((timer) => clearTimeout(timer))
  timers.clear()
  failures.clear()
  idle.clear()
  jobs.clear()
  seenRunning.clear()
  watched.clear()
  doneHandlers.clear()
  restored = false
  actor = undefined; sessionGeneration += 1; initiated.clear(); retained.clear()
  snapshot = []
  emit()
}
