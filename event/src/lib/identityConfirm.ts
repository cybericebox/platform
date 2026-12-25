// The one place that asks the signed-in person to confirm it is them. The api client calls confirmIdentity() on any
// answer STEP_UP_REQUIRED and repeats the request after a yes, so no screen handles that answer on its own. The dialog
// (components/event/IdentityConfirmDialog, mounted once in the root layout) registers itself here.

type Ask = (action?: string) => Promise<boolean>

let ask: Ask | null = null
let current: Promise<boolean> | null = null

/** The dialog on this page; returns how to take it away. */
export function registerIdentityConfirm(fn: Ask): () => void {
  ask = fn
  // a question of a dialog that is gone will never be answered: the next one asks afresh
  return () => { if (ask === fn) { ask = null; current = null } }
}

/** true: the session was confirmed just now. false: cancelled, or no dialog here. Requests that ask together share one dialog. */
export function confirmIdentity(action?: string): Promise<boolean> {
  if (!ask) return Promise.resolve(false)
  current ??= ask(action).finally(() => { current = null })
  return current
}

/** The code of what is confirmed, from the refusal of the server (Status.Context.action); undefined when it names none. */
export function actionToConfirm(body: unknown): string | undefined {
  const action = (body as { Status?: { Context?: { action?: unknown } | null } } | null | undefined)?.Status?.Context?.action
  return typeof action === "string" ? action : undefined
}
