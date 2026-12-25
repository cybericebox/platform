"use client"
import { useEffect } from "react"

// The shell's main area and the table regions scroll inside the page, so the browser does not bring their position
// back with "back". It is remembered per address here and put back after a history step.
const SCROLLERS = "[data-admin-scroll-root], [data-scroll-memory]"
export const RESTORE_WINDOW_MS = 2_000

const address = () => window.location.pathname + window.location.search

export function useScrollMemory(): void {
  useEffect(() => {
    const places = new Map<string, Map<number, number>>()
    let stop = () => {}

    const remember = (event: Event) => {
      const node = event.target
      if (!(node instanceof HTMLElement) || !node.matches(SCROLLERS)) return
      const index = Array.from(document.querySelectorAll(SCROLLERS)).indexOf(node)
      const at = places.get(address()) ?? new Map<number, number>()
      at.set(index, node.scrollTop)
      places.set(address(), at)
    }

    const restore = () => {
      stop()
      // Copied now: what the leaving page still scrolls under the new address must not change the target.
      const wanted = new Map(places.get(address()))
      if (![...wanted.values()].some((top) => top > 0)) return
      const apply = () => {
        const nodes = document.querySelectorAll<HTMLElement>(SCROLLERS)
        wanted.forEach((top, index) => { const node = nodes[index]; if (node && node.scrollTop !== top) node.scrollTop = top })
      }
      // The page (and then its data) appears in steps: put the position back after each, for a short while,
      // and leave it alone as soon as the person scrolls or clicks.
      const observer = new MutationObserver(apply)
      observer.observe(document.body, { childList: true, subtree: true })
      const first = window.setTimeout(apply)
      const done = window.setTimeout(() => stop(), RESTORE_WINDOW_MS)
      const own = ["wheel", "touchstart", "pointerdown", "keydown"]
      const release = () => stop()
      // eslint-disable-next-line @eslint-react/web-api-no-leaked-event-listener -- removed by stop(), which the effect cleanup calls
      own.forEach((type) => window.addEventListener(type, release, { passive: true }))
      stop = () => {
        observer.disconnect()
        window.clearTimeout(first)
        window.clearTimeout(done)
        own.forEach((type) => window.removeEventListener(type, release))
        stop = () => {}
      }
    }

    document.addEventListener("scroll", remember, true)
    window.addEventListener("popstate", restore)
    return () => {
      stop()
      document.removeEventListener("scroll", remember, true)
      window.removeEventListener("popstate", restore)
    }
  }, [])
}
