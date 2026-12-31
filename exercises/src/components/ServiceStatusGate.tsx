"use client"

import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from "react"

import { ServerDownPicture } from "@ui/state-pictures/StatePicture"
import { PageOutline } from "@ui/page-outline/PageOutline"
import { Button } from "@/components/ui/button"
import { apiOrigin } from "@/lib/origins"
import { getServiceStatus, probeService, reportServiceAvailable, startOutageGrace, subscribeServiceStatus } from "@/lib/serviceStatus"

// A failed call is confirmed by one probe 15 s after the failure (see startOutageGrace), so
// a short backend restart never flashes the modal.
// Seconds between automatic tries while the outage lasts.
const BACKOFF_S = [3, 5, 10, 20, 30]

function backoff(attempt: number): number {
  return BACKOFF_S[Math.min(attempt, BACKOFF_S.length - 1)] * 1000
}

// The app root that stays rendered (set in app/layout.tsx), and the bar of its frame.
const APP_ROOT = "[data-app-root]"
const BAR = "header.ib-topbar"

// What the overlay covers, dimmed and inert. Under the site's bar (beside the sidebar) only the content: the bar and the
// sidebar stay in view and usable, their menus above the overlay. A screen without a bar is covered as a whole.
function useCover(): CSSProperties | undefined {
  const [area, setArea] = useState<{ top: number; left: number } | null>(null)
  useEffect(() => {
    let covered: HTMLElement | null = null
    const release = () => {
      covered?.classList.remove("ib-service-down-behind")
      covered?.removeAttribute("inert")
    }
    const cover = () => {
      const bar = document.querySelector<HTMLElement>(BAR)
      const content = bar && document.querySelector<HTMLElement>("main#main")
      const target = content || document.querySelector<HTMLElement>(APP_ROOT)
      if (target !== covered) {
        release()
        covered = target
        covered?.classList.add("ib-service-down-behind")
        covered?.setAttribute("inert", "")
      }
      const next = content ? { top: bar.getBoundingClientRect().bottom, left: content.getBoundingClientRect().left } : null
      setArea((previous) => (previous?.top === next?.top && previous?.left === next?.left ? previous : next))
    }
    cover()
    // the page behind may still change under the overlay (the sidebar works), and so may the window
    const changes = new MutationObserver(cover)
    changes.observe(document.body, { childList: true, subtree: true })
    window.addEventListener("resize", cover)
    return () => {
      changes.disconnect()
      window.removeEventListener("resize", cover)
      release()
    }
  }, [])
  return area ? { ...area, zIndex: "calc(var(--ib-z-header, 40) - 1)" } : undefined
}

function OutageOverlay({ onCheck }: { onCheck: () => Promise<void> }) {
  const t = useT()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const textId = useId()
  const attemptRef = useRef(0)
  const [deadline, setDeadline] = useState(() => Date.now() + backoff(0))
  const [now, setNow] = useState(() => Date.now())
  const [checking, setChecking] = useState(false)
  const checkingRef = useRef(false)

  const check = useCallback(async () => {
    if (checkingRef.current) return
    checkingRef.current = true
    setChecking(true)
    try {
      await onCheck()
    } finally {
      attemptRef.current += 1
      checkingRef.current = false
      setChecking(false)
      const at = Date.now()
      setNow(at)
      setDeadline(at + backoff(attemptRef.current))
    }
  }, [onCheck])

  const style = useCover()
  useEffect(() => { buttonRef.current?.focus() }, [])

  useEffect(() => {
    if (checking) return
    const id = window.setInterval(() => {
      const at = Date.now()
      setNow(at)
      if (at >= deadline) void check()
    }, 1000)
    return () => window.clearInterval(id)
  }, [checking, deadline, check])

  const seconds = Math.max(1, Math.ceil((deadline - now) / 1000))
  // Not dismissable: Esc does nothing. Not modal: the bar and the sidebar stay reachable.
  return <div className="ib-service-down" data-ib-service-down style={style}>
    <div className="ib-service-down__card" role="alertdialog" aria-labelledby={titleId} aria-describedby={textId} tabIndex={-1}>
      <ServerDownPicture />
      <PageOutline kind="network" />
      <h2 className="ib-service-down__title" id={titleId}>{t("serviceGate.title")}</h2>
      <p className="ib-service-down__text" id={textId}>{t("serviceGate.body")}</p>
      <p className="ib-service-down__status" role="status" aria-live="polite">{checking ? t("serviceGate.checking") : t("serviceGate.nextTry", { seconds })}</p>
      <Button ref={buttonRef} type="button" variant="outline" className="mt-2 w-full" busy={checking} busyLabel={t("serviceGate.checking")} onClick={() => { void check() }}>{t("serviceGate.retryNow")}</Button>
    </div>
  </div>
}

/**
 * App-wide «server unavailable» overlay (DS patterns/service-down), the same as the event site's. API calls report network
 * failures and 5xx into the status store; one probe 15 s after the first failure confirms before the
 * card shows. The content stays rendered, dimmed and inert underneath (the bar stays usable); the overlay cannot be
 * dismissed, retries on a 3/5/10/20/30 s backoff or on “Try now”, and
 * closes by itself once the API answers.
 */
export function ServiceStatusGate() {
  const status = useSyncExternalStore(subscribeServiceStatus, getServiceStatus, () => "up" as const)

  useEffect(() => {
    if (status !== "suspect") return
    return startOutageGrace(() => probeService(apiOrigin))
  }, [status])

  const onCheck = useCallback(async () => {
    if (!await probeService(apiOrigin)) return
    // Whoever listens (the session and rights checks, the list, failed blocks) reads again; the page and what was typed stay.
    reportServiceAvailable()
  }, [])

  if (status !== "down") return null
  return <OutageOverlay onCheck={onCheck} />
}
