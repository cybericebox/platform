"use client"

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from "react"

import { ServerDownPicture } from "@ui/state-pictures/StatePicture"
import { PageOutline } from "@ui/page-outline/PageOutline"
import { Button } from "@/components/ui/button"

import { apiOrigin } from "@/lib/origins"
import { getServiceStatus, probeService, reportServiceAvailable, startOutageGrace, subscribeServiceStatus } from "@/lib/serviceStatus"
import "@/components/ui/service-down.css"
import { useT } from "@/i18n/useT"

// A failed call is confirmed by one probe 15 s after the failure (see startOutageGrace), so
// a short backend restart never flashes the overlay.
// Seconds between automatic tries while the outage lasts.
const BACKOFF_S = [3, 5, 10, 20, 30]

function backoff(attempt: number): number {
  return BACKOFF_S[Math.min(attempt, BACKOFF_S.length - 1)] * 1000
}

// The bar of the profile and of the error pages.
const BAR = "header[data-topbar]"

type Area = { top: number } | null

// What the overlay covers, dimmed and inert. Under the site's bar only the content (the area is where the overlay then
// starts): the bar stays in view and usable, its menus above the overlay. A page without the bar (the sign-in pages) is
// covered as a whole: every other child of <body>.
function useCover(overlay: React.RefObject<HTMLElement | null>): Area {
  const [area, setArea] = useState<Area>(null)
  useEffect(() => {
    const own = overlay.current
    const opener = document.activeElement as HTMLElement | null
    let covered: Element[] = []
    const set = (next: Element[]) => {
      for (const el of covered.filter((el) => !next.includes(el))) {
        el.classList.remove("ib-service-down-behind")
        el.removeAttribute("inert")
        el.removeAttribute("aria-hidden")
      }
      for (const el of next.filter((el) => !covered.includes(el))) {
        el.classList.add("ib-service-down-behind")
        el.setAttribute("inert", "")
        el.setAttribute("aria-hidden", "true")
      }
      covered = next
    }
    const rest = Array.from(document.body.children).filter((el) => el !== own && el.tagName !== "SCRIPT")
    const cover = () => {
      const bar = document.querySelector<HTMLElement>(BAR)
      const content = bar && document.querySelector<HTMLElement>("main#main")
      set(content ? [content] : rest)
      const top = content ? bar.getBoundingClientRect().bottom : null
      setArea((previous) => (top === (previous?.top ?? null) ? previous : top === null ? null : { top }))
    }
    cover()
    // the page behind may still change under the overlay (the bar works), and so may the window
    const changes = new MutationObserver(cover)
    changes.observe(document.body, { childList: true, subtree: true })
    window.addEventListener("resize", cover)
    return () => {
      changes.disconnect()
      window.removeEventListener("resize", cover)
      set([])
      opener?.focus?.()
    }
  }, [overlay])
  return area
}

function ServiceDown({ onCheck }: { onCheck: () => Promise<void> }) {
  const t = useT()
  const overlayRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const textId = useId()
  const attemptRef = useRef(0)
  const [deadline, setDeadline] = useState(() => Date.now() + backoff(0))
  const [now, setNow] = useState(() => Date.now())
  const [checking, setChecking] = useState(false)
  const checkingRef = useRef(false)

  const area = useCover(overlayRef)
  // under a bar the card is not modal: the bar stays reachable
  const whole = area === null
  const style: CSSProperties | undefined = area ? { top: area.top, zIndex: "calc(var(--z-topbar, 40) - 1)" } : undefined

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

  useEffect(() => {
    buttonRef.current?.focus()
    if (!whole) return
    // not dismissable: Esc does nothing, Tab stays on the card's only control
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
      } else if (event.key === "Tab") {
        event.preventDefault()
        ;(buttonRef.current ?? cardRef.current)?.focus()
      }
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [whole])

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
  return <div ref={overlayRef} className="ib-service-down" style={style}>
    <div ref={cardRef} className="ib-service-down__card" role="alertdialog" aria-modal={whole || undefined} aria-labelledby={titleId} aria-describedby={textId} tabIndex={-1}>
      <ServerDownPicture />
      <PageOutline kind="network" />
      <h2 className="ib-service-down__title" id={titleId}>{t("serviceGate.title")}</h2>
      <p className="ib-service-down__text" id={textId}>{t("serviceGate.body")}</p>
      <p className="ib-service-down__status">{checking ? t("serviceGate.checking") : t("serviceGate.nextTry", { seconds })}</p>
      {/* the countdown changes every second and stays silent; only the check itself is announced */}
      <span className="sr-only" role="status">{checking ? t("serviceGate.checking") : ""}</span>
      <Button ref={buttonRef} type="button" variant="outline" className="w-full" busy={checking} busyLabel={t("serviceGate.checking")} onClick={() => { void check() }}>{t("serviceGate.retryNow")}</Button>
    </div>
  </div>
}

/**
 * App-wide «server unavailable» overlay (DS patterns/service-down), the same as the event
 * site's. API calls report network failures and 5xx into the status store; two probes 15 s
 * apart confirm before the overlay shows. The page stays rendered, dimmed and inert behind
 * it; it cannot be dismissed, retries on a 3/5/10/20/30 s backoff or on "Try now",
 * and closes by itself once the API answers. Under the site's bar only the content is covered.
 */
export function ServiceStatusGate() {
  const status = useSyncExternalStore(subscribeServiceStatus, getServiceStatus, () => "up" as const)

  useEffect(() => {
    if (status !== "suspect") return
    return startOutageGrace(() => probeService(apiOrigin))
  }, [status])

  const onCheck = useCallback(async () => {
    if (!await probeService(apiOrigin)) return
    // Screens refetch what failed through onServiceRestored.
    reportServiceAvailable()
  }, [])

  if (status !== "down") return null
  return <ServiceDown onCheck={onCheck} />
}
