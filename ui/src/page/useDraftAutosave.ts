"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/** What the head of an editor says about its draft. */
/** `error`: not saved, will be tried again; `stopped`: not saved and not tried again (somebody else's change was met). */
export type AutosaveStatus = "saved" | "saving" | "error" | "stopped" | "invalid"

export const autosaveDelay = 800
export const autosaveRetryDelay = 5000

/**
 * A draft that saves itself (root AGENTS.md, «Feedback»): every valid change is written shortly after the last edit, one
 * write after another; a failed one is repeated. It is given out only by «Опублікувати».
 */
export function useDraftAutosave({ body, dirty, valid = true, enabled = true, save, onError }: {
  /** What would be written now, as one string: the document and its content. */
  body: string
  dirty: boolean
  valid?: boolean
  enabled?: boolean
  save: () => Promise<unknown>
  /** Says what went wrong, once for a change; false: do not repeat (someone else's change was met). */
  onError: (error: unknown) => boolean | void
}) {
  const [failed, setFailed] = useState<{ body: string; repeat: boolean } | null>(null)
  const latest = useRef({ body, dirty, valid, enabled, save, onError })
  useEffect(() => { latest.current = { body, dirty, valid, enabled, save, onError } })
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const written = useRef<string | null>(null)
  const said = useRef<string | null>(null)

  /** Runs a write of the same document after the ones before it. */
  const run = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(task, task)
    queue.current = next.catch(() => undefined)
    return next
  }, [])

  /** Saves what waits now (before publishing); false when it could not be saved. */
  const flush = useCallback(() => run(async () => {
    const now = latest.current
    if (!now.dirty || written.current === now.body) return true
    if (!now.valid) return false
    try {
      await now.save()
      written.current = now.body
      said.current = null
      setFailed(null)
      return true
    } catch (error) {
      const repeat = said.current === now.body ? true : now.onError(error) !== false
      said.current = now.body
      setFailed({ body: now.body, repeat })
      return false
    }
  }), [run])

  useEffect(() => { if (!dirty) written.current = null }, [dirty])
  const broken = failed?.body === body ? failed : null

  useEffect(() => {
    if (!enabled || !dirty || !valid || broken && !broken.repeat) return
    const timer = setTimeout(() => void flush(), broken ? autosaveRetryDelay : autosaveDelay)
    return () => clearTimeout(timer)
  }, [enabled, dirty, valid, body, broken, flush])

  // Leaving the editor inside the delay still writes the last change.
  useEffect(() => () => { if (latest.current.enabled) void flush() }, [flush])

  const status: AutosaveStatus = !dirty ? "saved" : !valid ? "invalid" : broken ? broken.repeat ? "error" : "stopped" : "saving"
  return { status, flush, run }
}
