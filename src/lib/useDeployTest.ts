/**
 * useDeployTest — drives the per-variant test-deploy lifecycle: start a deploy (or
 * attach to a running one) and poll its status until it is Ready or Failed. Leaving
 * the screen only stops the polling; the lab lives until the author ends it (close)
 * or its lease runs out, so the author can come back to it.
 *
 * The deploy is stateless on the server (the lab group IS the state), so this hook
 * owns nothing but the active deploy id and a polling timer. Stale responses (from
 * a deploy that was closed or restarted) are dropped by comparing against the live
 * id, so a slow in-flight poll can never overwrite a newer deploy's state.
 */
import { useCallback, useEffect, useRef, useState } from "react"

import { proxyDestinationNext } from "./proxyDestination"
import { newGrantTabName, submitGrant } from "./submitGrant"
import { ApiError } from "@/api/client"
import { isTerminalPhase } from "@/lib/deployStatus"
import { deployVariant, deployStatus, destroyDeploy, openDeployLink, type DeployTask, type DeployStatus, type DeployKind } from "@/api/exercises/deploy"

const POLL_MS = 4000
/** A ready lab keeps being polled for the VPN state: fast until the VPN connects, slow after. */
const READY_POLL_MS = 3000
const CONNECTED_POLL_MS = 10000
/** A failing poll backs off from the normal pace up to this. */
const MAX_BACKOFF_MS = 60000

/** Opening a web device: the grant is fetched on every click, nothing is kept. */
export type DeployLinkState = "idle" | "opening" | "error"

/** The browser refused the new tab (pop-ups blocked). */
export class PopupBlockedError extends Error {}

export type DeployTestState = {
  deployId: string | null
  status: DeployStatus | null
  error: string | null
  /** The raw failure behind `error`, for mapping its backend code to a message. */
  errorCause: unknown
  /** Tasks whose flags the author finds in the lab, known from the start of the deploy. */
  tasks: DeployTask[]
  /** A static test has no lab: it is ready at once and is polled only for the lease and solved tasks. */
  kind: DeployKind
  /** The server no longer knows the deploy (404): it was removed, so polling stopped. */
  gone: boolean
  /** true while starting or polling a not-yet-terminal deploy. */
  busy: boolean
  link: DeployLinkState
  /** "device:port" of the row being opened. */
  linkKey: string | null
  linkError: unknown
}

/** What a static test shows before (and without) any status answer. */
const STATIC_READY: DeployStatus = { Phase: "Ready", Ready: true, Gateways: [] }

const IDLE: DeployTestState = { deployId: null, status: null, error: null, errorCause: null, tasks: [], kind: "lab", gone: false, busy: false, link: "idle", linkKey: null, linkError: null }

export function useDeployTest() {
  const [state, setState] = useState<DeployTestState>(IDLE)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activeId = useRef<string | null>(null)
  const requestSequence = useRef(0)
  const readySeen = useRef(false)
  const kindRef = useRef<DeployKind>("lab")
  const failures = useRef(0)
  /** The deploy whose next poll waits for the tab to become visible again. */
  const parked = useRef<string | null>(null)

  const clearTimer = () => {
    parked.current = null
    failures.current = 0
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }

  const lastLink = useRef<{ device: string; port: number; destination?: string } | null>(null)

  // The tab is opened synchronously inside the click, before the request, so the browser treats it as
  // user-initiated, and gets a unique name; once the grant arrives it is posted into that tab by a form,
  // never put in a URL.
  const openLink = useCallback((device: string, port: number, destination?: string) => {
    const id = activeId.current
    if (!id) return
    lastLink.current = { device, port, destination }
    const tabName = newGrantTabName()
    const tab = window.open("about:blank", tabName)
    if (!tab) {
      setState((p) => ({ ...p, link: "error", linkKey: null, linkError: new PopupBlockedError() }))
      return
    }
    tab.opener = null
    setState((p) => ({ ...p, link: "opening", linkKey: `${device}:${port}`, linkError: null }))
    openDeployLink(id, device, port).then((link) => {
      submitGrant(tabName, { url: link.URL, grant: link.Grant }, proxyDestinationNext(link.URL, destination))
      if (activeId.current === id) setState((p) => ({ ...p, link: "idle", linkKey: null }))
    }).catch((error) => {
      tab.close()
      if (activeId.current === id) setState((p) => ({ ...p, link: "error", linkKey: null, linkError: error }))
    })
  }, [])

  const retryLink = useCallback(() => {
    if (lastLink.current) openLink(lastLink.current.device, lastLink.current.port, lastLink.current.destination)
  }, [openLink])

  const pollRef = useRef<(id: string) => Promise<void>>(async () => {})

  // A hidden tab does not poll: the next poll waits until the tab is shown again.
  const schedule = useCallback((id: string, ms: number) => {
    if (typeof document !== "undefined" && document.hidden) {
      parked.current = id
      return
    }
    timer.current = setTimeout(() => void pollRef.current(id), ms)
  }, [])

  const poll = useCallback(async (id: string) => {
    parked.current = null
    let s: DeployStatus
    try {
      s = await deployStatus(id)
    } catch (e) {
      if (activeId.current !== id) return
      if (e instanceof ApiError && e.status === 404) {
        // The lab is gone: nothing left to poll.
        setState((p) => ({ ...p, gone: true, busy: false }))
        return
      }
      if (readySeen.current) {
        // A ready lab is only polled for the VPN state: a hiccup keeps the last status and tries again, slower each time.
        failures.current += 1
        schedule(id, Math.min((kindRef.current === "static" ? CONNECTED_POLL_MS : READY_POLL_MS) * 2 ** failures.current, MAX_BACKOFF_MS))
        return
      }
      setState((p) => ({ ...p, error: (e as Error).message, errorCause: e, busy: false }))
      return
    }
    if (activeId.current !== id) return // a newer deploy (or a close) superseded this one
    failures.current = 0
    const failed = !s.Ready && isTerminalPhase(s.Phase)
    readySeen.current = s.Ready
    // A static answer only refreshes the lease and solved tasks over the ready screen.
    const isStatic = kindRef.current === "static"
    setState((p) => ({ ...p, status: isStatic ? { ...(p.status ?? STATIC_READY), ...s } : s, busy: !s.Ready && !failed }))
    if (!failed && !s.Expired) {
      schedule(id, isStatic ? CONNECTED_POLL_MS : s.Ready ? (s.VPNConnected ? CONNECTED_POLL_MS : READY_POLL_MS) : POLL_MS)
    }
  }, [schedule])
  useEffect(() => { pollRef.current = poll }, [poll])

  useEffect(() => {
    const resume = () => {
      if (document.hidden) {
        // A poll already waiting on its timer is parked too.
        if (timer.current && activeId.current) {
          clearTimeout(timer.current)
          timer.current = null
          parked.current = activeId.current
        }
        return
      }
      const id = parked.current
      if (!id || activeId.current !== id) return
      parked.current = null
      void pollRef.current(id)
    }
    document.addEventListener("visibilitychange", resume)
    return () => document.removeEventListener("visibilitychange", resume)
  }, [])

  const start = useCallback(
    async (exerciseId: string, versionId: string, variantId: string, leaseMinutes?: number, noLab?: boolean) => {
      const sequence = ++requestSequence.current
      clearTimer()
      readySeen.current = false
      kindRef.current = "lab"
      const previousId = activeId.current
      activeId.current = null
      if (previousId) void Promise.resolve(destroyDeploy(previousId)).catch(() => {})
      setState({ ...IDLE, busy: true })
      let deployID: string
      let tasks: DeployTask[]
      let kind: DeployKind
      try {
        ;({ DeployID: deployID, Tasks: tasks = [], Kind: kind = "lab" } = await (noLab ? deployVariant(exerciseId, versionId, variantId, leaseMinutes, true) : leaseMinutes ? deployVariant(exerciseId, versionId, variantId, leaseMinutes) : deployVariant(exerciseId, versionId, variantId)))
      } catch (e) {
        if (sequence === requestSequence.current) setState({ ...IDLE, error: (e as Error).message, errorCause: e })
        return
      }
      if (sequence !== requestSequence.current) {
        void Promise.resolve(destroyDeploy(deployID)).catch(() => {})
        return
      }
      activeId.current = deployID
      kindRef.current = kind
      readySeen.current = kind === "static"
      setState((p) => ({ ...p, deployId: deployID, tasks, kind, ...(kind === "static" ? { status: STATIC_READY, busy: false } : {}) }))
      void poll(deployID)
    },
    [poll]
  )

  /** Reopen a deploy that is already running: poll it instead of creating a new one. */
  const attach = useCallback(
    (deployID: string, tasks: DeployTask[], kind: DeployKind = "lab") => {
      ++requestSequence.current
      clearTimer()
      const isStatic = kind === "static"
      kindRef.current = kind
      readySeen.current = isStatic
      activeId.current = deployID
      setState({ ...IDLE, busy: !isStatic, deployId: deployID, tasks, kind, status: isStatic ? STATIC_READY : null })
      void poll(deployID)
    },
    [poll]
  )

  const close = useCallback(() => {
    ++requestSequence.current
    clearTimer()
    const id = activeId.current
    activeId.current = null
    if (id) void Promise.resolve(destroyDeploy(id)).catch(() => {})
    setState(IDLE)
  }, [])

  // Leaving the screen stops the polling and drops a start still in flight (its lab is
  // torn down when it answers); a lab that is already known keeps running.
  useEffect(
    () => () => {
      ++requestSequence.current
      clearTimer()
      activeId.current = null
    },
    []
  )

  return { ...state, start, attach, close, openLink, retryLink }
}
