"use client"

import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"

import { ServerDownPicture } from "@ui/state-pictures/StatePicture"
import { PageOutline } from "@ui/page-outline/PageOutline"
import { Button } from "@/components/ui/button"
import { apiOrigin } from "@/lib/origins"
import { getServiceStatus, probeService, reportServiceAvailable, startOutageGrace, subscribeServiceStatus } from "@/lib/serviceStatus"
import { APP_ROOT_ID } from "@/lib/appRoot"

// A failed call is confirmed by one probe 15 s after the failure (see startOutageGrace), so
// a short backend restart never flashes the modal.
// Seconds between automatic tries while the outage lasts.
const BACKOFF_S = [3, 5, 10, 20, 30]

function backoff(attempt: number): number {
  return BACKOFF_S[Math.min(attempt, BACKOFF_S.length - 1)] * 1000
}

type Area = { top: number; left: number; zIndex: number }

// Just under the site header (z-index 40), and under the phone menu and the account menus.
const UNDER_HEADER = 39

/**
 * The page behind stays rendered, dimmed and inert. With a site header on screen only the content (main and footer) is
 * covered, so the header and the side menu keep working; without one the whole app is.
 */
function useCoveredArea(): Area | null {
  const [area, setArea] = useState<Area | null>(null)
  useLayoutEffect(() => {
    const root = document.getElementById(APP_ROOT_ID)
    if (!root) return
    let covered: Element[] = []
    const cover = (next: Element[]) => {
      for (const element of covered) if (!next.includes(element)) { element.classList.remove("ib-service-down-behind"); element.removeAttribute("inert") }
      for (const element of next) { element.classList.add("ib-service-down-behind"); element.setAttribute("inert", "") }
      covered = next
    }
    const place = () => {
      const bar = root.querySelector("header.ib-topbar, [data-topbar]")
      const main = root.querySelector("main")
      if (!bar || !main) {
        cover([root])
        setArea(null)
        return
      }
      cover([main, ...[...root.querySelectorAll("footer")].filter((footer) => !main.contains(footer))])
      const top = Math.max(0, Math.round(bar.getBoundingClientRect().bottom))
      const left = Math.max(0, Math.round(main.getBoundingClientRect().left))
      setArea((old) => old?.top === top && old.left === left ? old : { top, left, zIndex: UNDER_HEADER })
    }
    place()
    // the header or the content may be replaced (another screen, another account) or move (window size)
    const observer = new MutationObserver(place)
    observer.observe(document.body, { childList: true, subtree: true })
    window.addEventListener("resize", place)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", place)
      cover([])
    }
  }, [])
  return area
}

function OutageDialog({ onCheck }: { onCheck: () => Promise<void> }) {
  const t = useT()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descId = useId()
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

  const area = useCoveredArea()
  // Focus starts on the retry button.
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
  return <div className="ib-service-down" style={area ?? undefined}>
    <div className="ib-service-down__card" role="alertdialog" aria-modal={area ? undefined : true} aria-labelledby={titleId} aria-describedby={descId}>
      <ServerDownPicture />
      <PageOutline kind="network" />
      <h2 className="ib-service-down__title" id={titleId}>{t("serviceGate.title")}</h2>
      <p className="ib-service-down__text" id={descId}>{t("serviceGate.body")}</p>
      <p className="ib-service-down__status" role="status" aria-live="polite">{checking ? t("serviceGate.checking") : t("serviceGate.nextTry", { seconds })}</p>
      <Button ref={buttonRef} type="button" variant="outline" className="w-full" busy={checking} busyLabel={t("busy.checking")} onClick={() => { void check() }}>{t("serviceGate.retryNow")}</Button>
    </div>
  </div>
}

/**
 * App-wide outage modal, the same as the event site's. API calls report network
 * failures and 5xx into the status store; one probe 15 s after the first failure confirms before the
 * modal shows. The page stays rendered and inert underneath (the header and side menu stay usable); it cannot be
 * dismissed, retries on a 3/5/10/20/30 s backoff or on "Try now", and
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
    // Whoever listens (the session check, lists, polled blocks, failed blocks) reads again; the page and what was typed stay.
    reportServiceAvailable()
  }, [])

  if (status !== "down") return null
  return <OutageDialog onCheck={onCheck} />
}
