"use client"

import { useEffect, useRef } from "react"
import { cn } from "@/utils/cn"
import "./ideas-mark.css"

// The mark of one wait only, «Cyber Brain picks ideas» (the owner's exception to the crest loader): flat thin lines in the
// colours of the design system that say ideas come together. The base style of every part is the finished drawing, so
// reduced motion shows it still; the motion stops while the mark is off screen or the tab is hidden.
export type IdeasMarkVariant = "net" | "device" | "crest"

/** Change this to switch the mark of the assistant page. */
export const IDEAS_MARK: IdeasMarkVariant = "net"

const at = (step: number) => ({ "--step": step }) as React.CSSProperties

/** Ideas connect into a small network: the nodes come in one by one, their links draw, the middle one lights up. */
function Net() {
  const links = ["M24 24 9 11", "M24 24 40 14", "M24 24 37 39", "M24 24 10 36", "M9 11 40 14", "M37 39 10 36"]
  const nodes: [number, number][] = [[9, 11], [40, 14], [37, 39], [10, 36]]
  return <>
    {links.map((d, i) => <path key={d} d={d} pathLength={1} className="im-line im-draw" style={at(i)} />)}
    {nodes.map(([x, y], i) => <circle key={`${x}-${y}`} cx={x} cy={y} r={3.5} className="im-node im-pop" style={at(i)} />)}
    <circle cx={24} cy={24} r={5} className="im-core im-light" />
  </>
}

/** An idea turns into a machine: the lines draw its screen and stand, then what runs on it is typed. */
function Device() {
  const frame = ["M7 9h34a2 2 0 0 1 2 2v21a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2z", "M19 34l-2 7h14l-2-7", "M12 41h24"]
  return <>
    {frame.map((d, i) => <path key={d} d={d} pathLength={1} className="im-line im-draw" style={at(i)} />)}
    <path d="M11 16l4 3.5-4 3.5" pathLength={1} className="im-ice im-draw" style={at(3)} />
    <path d="M19 23h9" pathLength={1} className="im-ice im-draw" style={at(4)} />
    <path d="M11 28h20" pathLength={1} className="im-faint im-draw" style={at(5)} />
  </>
}

/** Loose points gather into the box of the crest, and its edges join them. */
function Crest() {
  // the seven corners of the box, and where each comes from
  const points: [number, number, number, number][] = [[24, 5, -9, -2], [41, 14.5, 4, -10], [41, 33.5, 5, 8], [24, 43, 9, 3], [7, 33.5, -5, 9], [7, 14.5, -4, -11], [24, 24, 12, -12]]
  const edges = ["M24 5 41 14.5V33.5L24 43 7 33.5V14.5z", "M7 14.5 24 24 41 14.5", "M24 24V43"]
  return <>
    {edges.map((d, i) => <path key={d} d={d} pathLength={1} className={cn(i ? "im-ice" : "im-line", "im-draw")} style={at(i + 3)} />)}
    {points.map(([x, y, dx, dy], i) => <circle key={`${x}-${y}`} cx={x} cy={y} r={2.25} className="im-dot im-gather" style={{ ...at(i), "--dx": `${dx}px`, "--dy": `${dy}px` } as React.CSSProperties} />)}
  </>
}

const DRAWINGS = { net: Net, device: Device, crest: Crest }

export function IdeasMark({ variant = IDEAS_MARK, className }: { variant?: IdeasMarkVariant; className?: string }) {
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
  const Drawing = DRAWINGS[variant]
  return <svg ref={ref} viewBox="0 0 48 48" aria-hidden="true" focusable="false" data-ideas-mark={variant} className={cn("ideas-mark", className)}><Drawing /></svg>
}

/** The loading block of the ideas: the same box and size as LoadingArea compact, with the mark instead of the crest. */
export function IdeasLoading({ message, variant }: { message: string; variant?: IdeasMarkVariant }) {
  return <div className="loading-area loading-area-compact">
    <span role="status" className="inline-flex leading-none">
      {/* the font size of the crest loader, so the mark takes exactly its place */}
      <span aria-hidden="true" className="crest-loader-auto inline-flex"><IdeasMark variant={variant} /></span>
      <span className="sr-only">{message}</span>
    </span>
    <span className="loading-area-label" aria-hidden="true">{message}</span>
  </div>
}
