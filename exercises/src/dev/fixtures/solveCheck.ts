import type { SolveCheck, SolveTask, SolveView } from "@/api/exercises/solveCheck"
import { FIXTURE_EXERCISE_ID } from "./data"

const task = (n: number, Name: string, rest: Partial<SolveTask>): SolveTask => ({ TaskID: `fx-task-${n}`, Name, State: "done", ...rest })
const steps = [
  { Number: 1, Label: "nmap -sV 10.8.3.0/24", Preview: "22/tcp open ssh\n80/tcp open http nginx" },
  { Number: 2, Label: "curl http://10.8.3.10/robots.txt", Preview: "Disallow: /backup/" },
  { Number: 3, Label: "curl http://10.8.3.10/backup/notes.txt", Preview: "admin: •••" },
]
const solved = (n: number, name: string) => task(n, name, { Outcome: "solved", Seconds: 312, Tokens: 48_200, Cost: 0.31, Steps: steps })

/** The check of the module as the server would answer it in the named state. */
export function buildSolveCheck(state: string): SolveView {
  const check = (State: SolveCheck["State"], Tasks: SolveTask[], rest: Partial<SolveCheck> = {}): SolveView => ({
    Available: true, Changed: false, Check: { ID: "fx-check", State, VersionID: "v", VariantID: "x", CreatedAt: new Date().toISOString(), Tasks, ...rest },
  })
  const waiting = [task(1, "Знайдіть відкриті порти", { State: "pending" }), task(2, "Прапор на вебсервері", { State: "pending" }), task(3, "Вхід на сервер бази даних", { State: "pending" })]
  switch (state) {
    case "off": return { Available: false, Changed: false, Check: null }
    case "starting": return check("starting", waiting)
    case "running": return check("running", [solved(1, waiting[0].Name), { ...waiting[1], State: "running", Tokens: 12_400 }, waiting[2]])
    case "done": return check("finished", [solved(1, waiting[0].Name), solved(2, waiting[1].Name), task(3, waiting[2].Name, { Outcome: "solved", Seconds: 940, Tokens: 131_000, Cost: 0.84, Steps: steps })], { Tokens: 227_400, Cost: 1.46 })
    case "partial": return { ...check("finished", [
      solved(1, waiting[0].Name), task(2, waiting[1].Name, { Outcome: "unsolved", Reason: "time", Seconds: 1800, Tokens: 402_000, Cost: 2.1, Steps: steps }),
      task(3, waiting[2].Name, { Outcome: "locked" }), task(4, "Перегляньте камеру спостереження", { Outcome: "unchecked", Reason: "web" }),
    ], { Tokens: 450_200, Cost: 2.41 }), Changed: true }
    case "failed": return check("failed", waiting.map((one) => ({ ...one, State: "done", Outcome: "unchecked", Reason: "lab" })), { FailureReason: "lab_failed" })
    case "stopped": return check("stopped", waiting.map((one) => ({ ...one, State: "done", Outcome: "unchecked", Reason: "stopped" })))
  }
  return { Available: true, Changed: false, Check: null }
}

/** The events of a chat that has made the module, put it into the catalogue and proposes the check. */
export function fixtureChat(): Response {
  const events: [string, object][] = [
    ["message", { id: "m1", role: "user", text: "Зроби модуль про вебсервер із забутою резервною копією" }],
    ["message", { id: "m2", role: "assistant", text: "Модуль готовий. Варто перевірити, чи його можна пройти." }],
    ["spec", { name: "Забута резервна копія", story: "Адміністратор лишив копію сайту у відкритій теці.", kind: "practice", category: "web", difficulty: "easy", tags: ["web"], tasks: [{ kind: "practice", name: "Прапор на вебсервері", answer: "flag", difficulty: "easy" }] }],
    ["archive", { name: "module.zip", size: 48_000 }], ["saved", { exercise_id: FIXTURE_EXERCISE_ID }], ["check_asked", {}], ["status", { status: "done" }],
  ]
  const text = events.map(([type, data], i) => `id: ${i + 1}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`).join("")
  // The stream stays open, as the server's does.
  return new Response(new ReadableStream({ start(out) { out.enqueue(new TextEncoder().encode(text)) } }), { status: 200, headers: { "Content-Type": "text/event-stream" } })
}
