"use client"

// "Confirm it is you" happens in a small window of the sign-in site, over the page that stays as it was. This file is the
// same in every frontend: it opens that window and learns from the server, and only from the server, that the person
// confirmed. Nothing the window could send to this page is read.
import { useCallback, useEffect, useRef, useState } from "react"

/** How often the state of the confirmation is read while the page waits. */
export const CONFIRM_POLL_MS = 2000

const WIDTH = 480
const HEIGHT = 640

/**
 * The address of the window on the sign-in site; `path` is its /step-up/ page as this site links it. return_to is the
 * page that waits, checked there against the platform's own sites.
 */
export const confirmWindowURL = (path: string, returnTo: string) => `${path}?window=1&return_to=${encodeURIComponent(returnTo)}`

/**
 * Opens the window, centred; on a phone it is a new tab. null: the browser blocked it. It opens empty and forgets this
 * page before it goes anywhere, so what it shows cannot drive this page.
 */
export function openConfirmWindow(url: string): Window | null {
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - WIDTH) / 2))
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - HEIGHT) / 2))
  const opened = window.open("", "cib-confirm", `popup,width=${WIDTH},height=${HEIGHT},left=${left},top=${top}`)
  if (!opened) return null
  try { opened.opener = null } catch { /* a window left from before is already on the sign-in site */ }
  opened.location.replace(url)
  opened.focus()
  return opened
}

/** waiting: the window is open; blocked: the browser did not open it; closed: it is gone and nothing was confirmed. */
export type ConfirmWindowState = "waiting" | "blocked" | "closed"

type StepUp = { StepUpExpiresAt: string | null }

/**
 * One wait for a confirmation. start() opens the window (call it from a click or as soon after one as can be), open()
 * opens it again, stop() gives up. onConfirmed runs once, when the server holds a confirmation newer than the one the
 * session had at start: the page asks only when the server refused, so an older one did not count.
 */
export function useConfirmWindow<S extends StepUp>({ url, getStatus, isFresh, onConfirmed }: {
  url: () => string
  getStatus: () => Promise<S>
  isFresh: (status: S) => boolean
  onConfirmed: () => void
}) {
  const [state, setState] = useState<ConfirmWindowState | null>(null)
  const [status, setStatus] = useState<S | null>(null)
  const opened = useRef<Window | null>(null)
  const baseline = useRef<Promise<string | null>>(Promise.resolve(null))
  // Counts the waits: an answer that arrives for an earlier one is dropped.
  const wait = useRef(0)
  const calls = useRef({ url, getStatus, isFresh, onConfirmed })
  useEffect(() => { calls.current = { url, getStatus, isFresh, onConfirmed } })

  const open = useCallback(() => {
    const current = opened.current
    if (current && !current.closed) {
      current.focus()
      setState("waiting")
      return
    }
    opened.current = openConfirmWindow(calls.current.url())
    setState(opened.current ? "waiting" : "blocked")
  }, [])

  const stop = useCallback(() => {
    wait.current++
    opened.current?.close()
    opened.current = null
    setState(null)
  }, [])

  const start = useCallback(() => {
    wait.current++
    setStatus(null)
    open()
    baseline.current = calls.current.getStatus().then((first) => {
      setStatus(first)
      return calls.current.isFresh(first) ? first.StepUpExpiresAt : null
    }, () => null)
  }, [open])

  const waiting = state !== null
  useEffect(() => {
    if (!waiting) return
    const mine = wait.current
    const check = async () => {
      // Read before the answer: a window that closes after confirming is not "closed without".
      const gone = opened.current?.closed === true
      const now = await calls.current.getStatus().catch(() => null)
      const before = await baseline.current
      if (mine !== wait.current) return
      if (now && calls.current.isFresh(now) && now.StepUpExpiresAt !== before) {
        stop()
        calls.current.onConfirmed()
        return
      }
      // The wait goes on: a provider's page may cut the link to the window while it is still open.
      if (gone) setState((was) => was === "waiting" ? "closed" : was)
    }
    const timer = setInterval(() => { void check() }, CONFIRM_POLL_MS)
    const onFocus = () => { void check() }
    window.addEventListener("focus", onFocus)
    return () => { clearInterval(timer); window.removeEventListener("focus", onFocus) }
  }, [waiting, stop])

  return { state, status, start, open, stop }
}
