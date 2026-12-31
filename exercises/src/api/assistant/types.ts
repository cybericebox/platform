// The contract between the authoring assistant screen and whatever feeds it. A session is one
// conversation that ends in a task archive. Everything the server tells the page arrives as one
// ordered stream of events; the page keeps no other state, so a reload or a dropped connection is
// repaired by reading the stream again from the last sequence number.

/**
 * The stages of the work after the conversation. The server sends the list that applies to the
 * task; a key the page does not know yet is shown as it is.
 */
export type StepKey = string

/** The stages the page has a name for. */
export const KNOWN_STEPS = ["author", "build", "provision", "configure", "snapshot", "exploit", "solve", "grade", "archive"] as const

/** queued: the stage waits for its turn, because the service builds only a few environments at once. */
export type StepStatus = "pending" | "queued" | "running" | "done" | "failed" | "skipped"

/**
 * loading: the sources of an existing task are on their way; no message is taken yet.
 * talking: the conversation is shaping the task. ready: the task description is complete and the
 * work can start. working: the stages are running. done / failed / stopped: the work has ended.
 * closed: the session is gone and nothing more can be done with it.
 */
export type SessionStatus = "loading" | "talking" | "ready" | "working" | "done" | "failed" | "stopped" | "closed"

/** One task of a module as the description lists it; the answers themselves are never sent. */
export interface SpecTask {
  kind: "theory" | "practice"
  name: string
  /** How a practice task is checked; empty when the service does not say. */
  answer: string
  difficulty: string
  /** What the task still needs and Cyber Brain did not make; the author adds it in the editor. */
  needs: SpecNeed[]
}

export type SpecNeed = "machine" | "files"

export interface TaskSpec {
  name: string
  story: string
  kind: string
  category: string
  /** The level the author asked for; the measured level comes with the measurement. */
  difficulty: string
  tags: string[]
  /** The tasks of a module, in order; absent for a single exercise. */
  tasks?: SpecTask[]
}

/**
 * How one test run ended. The service reports more detail than the page shows; the source maps it
 * here (its three budget verdicts become out_of_budget, a failure of the model endpoint becomes
 * excluded).
 *
 * done: the run finished and its outcome is judged elsewhere. stopped: ended from outside.
 * excluded: the run broke for a reason that says nothing about the task; it is not an outcome and
 * is not counted in the measurement.
 */
export type RunVerdict = "solved" | "gave_up" | "wrong_answers" | "out_of_budget" | "stalled" | "refused" | "done" | "stopped" | "excluded"

export interface Measure {
  runs: number
  solved: number
  /** Median number of actions in the solved runs; null when none was solved. */
  actionsMedian: number | null
  band: string
  /** False while the level scale has no reference tasks for this kind: the band is an estimate. */
  calibrated: boolean
  /** The tester solves the task almost at once: it does not hold its level. */
  trivial: boolean
  /** Which tester produced the numbers; measurements of different versions are not comparable. */
  solverVersion?: string
  /** Attempts left out of the numbers above because they broke for an outside reason. */
  excluded?: number
}

/** A file the author gave the assistant as input. It never becomes part of the task. */
export interface Attachment {
  id: string
  name: string
  size: number
}

/** An existing task to continue from: the session starts with its sources. */
export interface SessionSeed {
  exerciseId: string
  versionId: string | null
}

export interface Idea {
  id: string
  title: string
  text: string
  kind: string
}

export type AssistantEvent = { seq: number } & (
  | { type: "status"; status: SessionStatus; expiresAt?: string }
  | { type: "message"; id: string; role: "user" | "assistant"; text: string; code?: string }
  /** A piece of an assistant message that is still being written. */
  | { type: "delta"; id: string; text: string }
  | { type: "message_end"; id: string }
  | { type: "spec"; spec: TaskSpec }
  | { type: "plan"; steps: StepKey[] }
  | { type: "step"; key: StepKey; status: StepStatus; at: number; error?: string; attempt?: number; attempts?: number; reason?: string }
  | { type: "log"; key: StepKey; line: string }
  | { type: "run"; run: number; total: number; verdict?: RunVerdict; actions?: number }
  /** One call of a tool within a stage: it begins (running) and ends (done, failed) with the same number. */
  | { type: "act"; key: StepKey; n: number; tool: string; summary: string; status: "running" | "done" | "failed"; at: number; run?: number }
  | { type: "action"; run: number; n: number; summary: string; deadEnd: boolean; thought?: string }
  | { type: "measure"; measure: Measure }
  | { type: "archive"; name: string; size: number }
  /** The whole list of the session's attachments after a change. */
  | { type: "attachments"; files: Attachment[] }
  /** The task is in the catalog. */
  | { type: "saved"; exerciseId: string }
  /** The task could not be saved to the catalog; the code is the platform's error code, "" when it gives none. */
  | { type: "save_failed"; code: string }
  /** The chat proposes to check the module by solving it; the names of the tasks it means, none for all. */
  | { type: "check_asked"; tasks: string[] }
  /** The chat was told how a check went. */
  | { type: "check" }
  | { type: "error"; message: string; code?: string }
)

export type AssistantEventBody = AssistantEvent extends infer E ? (E extends { seq: number } ? Omit<E, "seq"> : never) : never

export interface AssistantSource {
  ideas(): Promise<Idea[]>
  /** Opens a session and returns its id. With a seed the session starts from that task's sources. */
  open(seed?: SessionSeed): Promise<string>
  send(sessionId: string, text: string): Promise<void>
  attach(sessionId: string, file: File): Promise<void>
  detach(sessionId: string, attachmentId: string): Promise<void>
  /** Starts the work on the described task. */
  start(sessionId: string): Promise<void>
  stop(sessionId: string): Promise<void>
  /**
   * Delivers every event after `afterSeq`, then new ones as they happen. `onDrop` is called when
   * the stream is lost; the caller subscribes again from its last sequence number.
   */
  subscribe(sessionId: string, afterSeq: number, onEvent: (event: AssistantEvent) => void, onDrop: (cause: unknown) => void): () => void
  download(sessionId: string): Promise<{ blob: Blob; filename: string }>
  /** Imports the finished task into the catalog as the author. The `saved` event carries its id. */
  save(sessionId: string): Promise<void>
  /** Whether a save of the session still runs: the events say how it ended, not that it goes on. */
  saveRunning(sessionId: string): Promise<boolean>
  close(sessionId: string): Promise<void>
}
