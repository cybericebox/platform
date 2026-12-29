"use client"

import { useEffect, useRef } from "react"
import { cn } from "@/utils/cn"
import "./ideas-mark.css"

// The mark of one wait only, «Cyber Brain picks ideas» (the owner's exception to the crest loader): three task cards
// shuffle, one comes forward and is marked with a check, in the second round another one with a flag. Flat thin lines in
// the colours of the design system; still with reduced motion, paused while off screen or with the tab hidden.
export function IdeasMark({ className }: { className?: string }) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let seen = true
    const sync = () => el.classList.toggle("is-paused", document.hidden || !seen)
    const io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
      seen = entries.at(-1)?.isIntersecting ?? true
      sync()
    })
    io?.observe(el)
    document.addEventListener("visibilitychange", sync)
    sync()
    return () => {
      io?.disconnect()
      document.removeEventListener("visibilitychange", sync)
    }
  }, [])
  return <svg ref={ref} viewBox="0 0 48 48" aria-hidden="true" focusable="false" data-ideas-mark="cards" className={cn("ideas-mark", className)}>
    <g className="im-k4">
      <rect x="-5.5" y="-9" width="11" height="18" rx="1.5" className="im-card" />
      <circle cx="0" cy="-3.5" r="1.3" className="im-line" />
      <circle cx="-2.5" cy="1.5" r="1.3" className="im-line" />
      <circle cx="2.5" cy="1.5" r="1.3" className="im-line" />
      <path d="M-.6 -2.400L-1.900 .400M.6 -2.400L1.900 .400" pathLength="1" className="im-line" />
    </g>
    <g className="im-k5">
      <rect x="-5.5" y="-9" width="11" height="18" rx="1.5" className="im-card" />
      <rect x="-3" y="-5" width="6" height="3" rx="0.6" className="im-line" />
      <rect x="-3" y="0" width="6" height="3" rx="0.6" className="im-line" />
      <path d="M-2.600 5.200l1.700 1.700 3.500-3.600" pathLength="1" className="im-ice im-k1" />
    </g>
    <g className="im-k6">
      <rect x="-5.5" y="-9" width="11" height="18" rx="1.5" className="im-card" />
      <path d="M-3 -5L-.5 -3L-3 -1" pathLength="1" className="im-line" />
      <path d="M.5 0H3" pathLength="1" className="im-line" />
      <path d="M-1.800 7.200V2.800" pathLength="1" className="im-ice im-k2" />
      <path d="M-1.800 3h4.600l-1.300 1.500 1.300 1.5h-4.600" pathLength="1" className="im-ice im-k3" />
    </g>
  </svg>
}

/** The loading block of the ideas: the same box and size as LoadingArea compact, with the mark instead of the crest. */
export function IdeasLoading({ message }: { message: string }) {
  return <div className="loading-area loading-area-compact">
    <span role="status" className="inline-flex leading-none">
      {/* the font size of the crest loader, so the mark takes exactly its place */}
      <span aria-hidden="true" className="crest-loader-auto inline-flex"><IdeasMark /></span>
      <span className="sr-only">{message}</span>
    </span>
    <span className="loading-area-label" aria-hidden="true">{message}</span>
  </div>
}
