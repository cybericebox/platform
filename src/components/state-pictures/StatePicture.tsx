"use client"

// The state pictures of every frontend (404, no access, server unavailable, load failed, mail sent, confirm it is you).
// Decorative thin-line drawings: each moving part is its own <svg> layer and all motion is in state-pictures.css
// (transform / opacity / stroke-dashoffset). No text, no dependencies, no inline styles.

import { useEffect, useRef, type ReactNode } from "react"

import "./state-pictures.css"

const FULL = "0 0 360 230"
const SMALL = "0 0 96 72"
const KEY = "0 0 96 64"

/** Motion stops while the picture is off screen or the tab is hidden. */
function usePaused() {
  const ref = useRef<HTMLDivElement>(null)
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
  return ref
}

function Picture({ name, className, children }: { name: string; className?: string; children: ReactNode }) {
  const ref = usePaused()
  return (
    <div ref={ref} aria-hidden="true" data-state-picture={name} className={["state-pic", `state-pic--${name}`, className].filter(Boolean).join(" ")}>
      {children}
    </div>
  )
}

const Ly = ({ vb = FULL, className, children }: { vb?: string; className?: string; children: ReactNode }) => (
  <svg className={className ? `ly ${className}` : "ly"} viewBox={vb} focusable="false">{children}</svg>
)
const R = (x: number, y: number, w: number, h: number, rx: number, className: string) => <rect x={x} y={y} width={w} height={h} rx={rx} className={className} />
const P = (d: string, className: string, unit = false) => <path d={d} className={className} pathLength={unit ? 1 : undefined} />
const L = (x1: number, y1: number, x2: number, y2: number, className: string) => <line x1={x1} y1={y1} x2={x2} y2={y2} className={className} />
const C = (cx: number, cy: number, r: number, className: string) => <circle cx={cx} cy={cy} r={r} className={className} />

/* 404: a zero is drawn, tries to fit the number, does not, and falls apart into the dashed place. */
const four = (x: number) => `M${x + 50} 165V65L${x} 136H${x + 68}`
const ZERO = [
  "M180 65a34 34 0 0 1 34 34",
  "M214 99v32",
  "M214 131a34 34 0 0 1-34 34",
  "M180 165a34 34 0 0 1-34-34",
  "M146 131V99",
  "M146 99a34 34 0 0 1 34-34",
]

export function NotFoundPicture({ className }: { className?: string }) {
  return (
    <Picture name="notfound" className={className}>
      <Ly>{L(30, 65, 330, 65, "guide")}{L(30, 165, 330, 165, "guide")}{L(30, 136, 330, 136, "axis")}</Ly>
      <Ly>{P(four(56), "ln drw", true)}{P(four(236), "ln drw", true)}</Ly>
      <Ly>{R(146, 65, 68, 100, 34, "ghost")}</Ly>
      <div className="zfit">
        {ZERO.map((d, i) => <Ly key={d} className={`bit b${i}`}>{P(d, "ln2 zseg", true)}</Ly>)}
      </div>
      <Ly className="cross">{L(170, 105, 190, 125, "red2")}{L(190, 105, 170, 125, "red2")}</Ly>
    </Picture>
  )
}

/* No access: a lock that is pulled at and refuses. The shackle legs run on inside the body, so no gap ever opens. */
const SHACKLE = "M153.5 142V100a26.5 26.5 0 0 1 53 0V142"

export function NoAccessPicture({ className }: { className?: string }) {
  return (
    <Picture name="noaccess" className={className}>
      <Ly className="in">{L(70, 160, 290, 160, "axis")}{L(180, 30, 180, 212, "axis")}</Ly>
      <Ly className="shk">{P(SHACKLE, "ln2")}</Ly>
      <Ly className="shk">{P(SHACKLE, "light l2", true)}</Ly>
      <Ly>{R(132, 122, 96, 72, 7, "body")}{R(138, 128, 84, 60, 4, "hair")}</Ly>
      <Ly>{R(132, 122, 96, 72, 7, "light l1")}</Ly>
      <Ly className="late">{P("M176.5 156.5a8 8 0 1 1 7 0L186 172H174Z", "red")}</Ly>
    </Picture>
  )
}

/* Server unavailable: the way breaks once, then quiet retries. */
const DOTS = Array.from({ length: 17 }, (_, i) => 20 + i * 20).flatMap((x) => [35, 55, 75, 95, 115, 135, 155, 175, 195].map((y) => [x, y] as const))

function Unit({ on }: { on: boolean }) {
  return [88, 106, 124].map((y) => (
    <g key={y}>
      {R(284, y, 50, 16, 3, on ? "ln" : "ln off")}
      {C(294, y + 8, 2, on ? "fill2" : "offdot")}
      {L(306, y + 8, 324, y + 8, on ? "ln2" : "hair")}
    </g>
  ))
}

export function ServerDownPicture({ className }: { className?: string }) {
  return (
    <Picture name="server" className={className}>
      <Ly>{DOTS.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={0.9} className="dot" />)}</Ly>
      <Ly className="try">{C(65, 115, 3.2, "fill2")}{L(50, 115, 65, 115, "ln2")}</Ly>
      <Ly>{C(52, 115, 13, "ln")}{C(52, 115, 4, "fill")}{L(65, 115, 120, 115, "ln")}{C(128, 115, 6, "node")}{L(136, 115, 165, 115, "ln")}</Ly>
      <Ly className="gone">{L(165, 115, 205, 115, "ln")}</Ly>
      <Ly className="gone">{L(205, 115, 232, 115, "ln")}{C(240, 115, 6, "node")}{L(248, 115, 282, 115, "ln")}<Unit on /></Ly>
      <Ly className="come">{L(205, 115, 232, 115, "hair")}{C(240, 115, 6, "node off")}{L(248, 115, 282, 115, "hair")}<Unit on={false} /></Ly>
      <Ly className="flow">{C(65, 115, 3, "fill2")}{C(92, 115, 3, "fill2")}{C(119, 115, 3, "fill2")}</Ly>
      <Ly className="come flash">{L(165, 107, 165, 123, "red2")}{L(205, 107, 205, 123, "red2")}</Ly>
    </Picture>
  )
}

/* Load failed: a page torn across; the lower half tries to come up and drops off. `small` is for a block. */
const zig = (x: number, y: number) => `M${x} ${y}l14-7${" 16 12 16-12".repeat(4)} 14 7`
const zigSmall = (y: number) => `M21 ${y}l6-3${" 7 5 7-5".repeat(3)} 6 3`

export function LoadErrorPicture({ small = false, className }: { small?: boolean; className?: string }) {
  if (small) {
    return (
      <Picture name="torn-small" className={className}>
        <Ly vb={SMALL}>
          {P("M26 36V8a4 4 0 0 1 4-4h36a4 4 0 0 1 4 4v28", "ln")}
          {L(34, 14, 58, 14, "thick")}{L(34, 21, 62, 21, "thick")}{L(34, 28, 52, 28, "thick")}
        </Ly>
        <Ly vb={SMALL} className="tearline">{P(zigSmall(38), "red")}</Ly>
        <div className="half">
          <Ly vb={SMALL}>
            {P("M26 44v20a4 4 0 0 0 4 4h36a4 4 0 0 0 4-4V44", "ln dimline")}
            {L(34, 53, 60, 53, "dashbar")}{L(34, 60, 54, 60, "dashbar")}
          </Ly>
        </div>
      </Picture>
    )
  }
  const bars = [86, 62, 90]
  return (
    <Picture name="torn" className={className}>
      <Ly>
        {P("M112 111V30a8 8 0 0 1 8-8h120a8 8 0 0 1 8 8v81", "ln")}
        {L(112, 44, 248, 44, "hair")}
        {R(124, 30, 40, 6, 3, "cell")}
        {[78, 96, 64].map((w, i) => <rect key={w} x={132} y={58 + i * 17} width={w} height={6} rx={3} className="headcell" />)}
      </Ly>
      <Ly className="tearline">{P(zig(102, 116), "red")}</Ly>
      <div className="half">
        <Ly>
          {P(zig(102, 128), "red faint")}
          {P("M112 123v77a8 8 0 0 0 8 8h120a8 8 0 0 0 8-8v-77", "ln dimline")}
          {bars.map((w, i) => <rect key={w} x={132} y={146 + i * 17} width={w} height={6} rx={3} className="dashbar" />)}
        </Ly>
        <Ly className="got">{bars.map((w, i) => <rect key={w} x={132} y={146 + i * 17} width={w} height={6} rx={3} className="gotbar" />)}</Ly>
      </div>
    </Picture>
  )
}

/* A letter was sent: it folds, leaves and arrives as the new first letter of an inbox. */
function Sheet() {
  return (
    <div className="ltr">
      <Ly className="sh">{R(130, 84, 100, 48, 3, "paper")}{L(142, 100, 218, 100, "hair")}{L(142, 110, 212, 110, "hair")}{L(142, 120, 186, 120, "hair")}</Ly>
      <Ly className="sh f1">{R(130, 132, 100, 48, 3, "paper")}{L(142, 150, 196, 150, "ln2")}{L(142, 170, 180, 170, "hair")}</Ly>
      <Ly className="b1">{R(130, 84, 100, 48, 3, "paper")}</Ly>
      <Ly className="sh f2">{R(130, 36, 100, 48, 3, "paper")}{L(142, 52, 190, 52, "thick")}{L(142, 64, 218, 64, "hair")}{L(142, 74, 206, 74, "hair")}</Ly>
      <Ly className="b2">{R(130, 84, 100, 48, 3, "paper")}</Ly>
    </div>
  )
}

export function MailPicture({ className }: { className?: string }) {
  return (
    <Picture name="mail" className={className}>
      <Ly className="list">{R(56, 108, 248, 42, 8, "row")}{R(56, 158, 248, 42, 8, "row")}</Ly>
      <div className="fly">
        <Ly className="env">{R(100, 100, 160, 96, 6, "paper")}</Ly>
        <Ly className="env open">{P("M100 103L180 50L260 103", "ln")}</Ly>
        <Sheet />
        <Ly className="env">
          {P("M100 102L180 158L260 102V190a6 6 0 0 1-6 6H106a6 6 0 0 1-6-6Z", "paper")}
          {L(101, 194, 156, 142, "hair")}{L(259, 194, 204, 142, "hair")}
        </Ly>
        <Ly className="closed">{P("M101 101H259L180 160Z", "paper")}{P("M101 101L180 160L259 101", "ln2")}</Ly>
      </div>
      <Ly className="arrived">{R(56, 58, 248, 42, 8, "rownew")}{L(110, 72, 196, 72, "thick")}{L(110, 86, 232, 86, "hair")}{L(250, 86, 290, 86, "ln2")}</Ly>
      <Ly className="letter">{R(69, 68, 28, 21, 3, "ln2")}{P("M69 70l14 10l14-10", "ln2")}</Ly>
      <Ly className="newmark">{C(98, 67, 4, "fill2")}</Ly>
    </Picture>
  )
}

/* Confirm it is you: one picture per method; `ok` is the common confirmed end. */
export type ConfirmKind = "totp" | "passkey" | "password"

const FINGER = [
  "M48 29c2 0 3.5 1.6 3.5 3.6v5",
  "M42 42v-9.4c0-3.4 2.7-6.1 6-6.1s6 2.7 6 6.1V41c0 2 .4 3.5 1.2 4.8",
  "M37 45c.8-2 1.1-4 1.1-6v-7c0-5.2 4.4-9.4 9.9-9.4s9.9 4.2 9.9 9.4v6",
  "M32.5 39v-7c0-8.4 6.9-15.2 15.5-15.2S63.5 23.6 63.5 32v3",
  "M36 15c3.4-2.6 7.5-4.1 12-4.1s8.6 1.5 12 4.1",
  "M45.5 35v5c0 3-.8 5.8-2.2 8",
]
const FINGER_PASSES = [[0, 5], [1, 2], [3, 4]]

/* the no-access lock at half size: the same body, shackle and keyhole proportions */
const SMALL_SHACKLE = "M35.3 36V15.7a12.7 12.7 0 0 1 25.4 0V36"

function Asking({ kind }: { kind: ConfirmKind }) {
  if (kind === "totp") {
    return (
      <>
        <Ly vb={KEY}>{R(32, 4, 32, 56, 7, "ln")}{L(43, 9, 53, 9, "hair")}</Ly>
        {[0, 1, 2, 3, 4, 5].map((i) => <Ly key={i} vb={KEY} className={`digit d${i}`}>{C(40 + (i % 3) * 8, 28 + Math.floor(i / 3) * 10, 2.4, "fill2")}</Ly>)}
      </>
    )
  }
  if (kind === "passkey") {
    return (
      <>
        <Ly vb={KEY}>{FINGER.map((d) => <path key={d} d={d} className="fp" />)}</Ly>
        {FINGER_PASSES.map((arcs, i) => <Ly key={arcs.join()} vb={KEY} className={`scan s${i}`}>{arcs.map((a) => <path key={a} d={FINGER[a]} className="fp on" />)}</Ly>)}
      </>
    )
  }
  return (
    <>
      <Ly vb={KEY} className="kshk">{P(SMALL_SHACKLE, "ln2")}{P(SMALL_SHACKLE, "light l2", true)}</Ly>
      <Ly vb={KEY}>{R(25, 26.3, 46, 34.6, 3.4, "body")}{R(27.9, 29.2, 40.2, 28.8, 2, "hair")}</Ly>
      <Ly vb={KEY} className="keyhole">{P("M46.3 42.8a3.84 3.84 0 1 1 3.4 0L50.9 50.3H45.1Z", "ln2")}</Ly>
    </>
  )
}

export function ConfirmPicture({ kind, ok = false, className }: { kind: ConfirmKind; ok?: boolean; className?: string }) {
  return (
    <Picture name="confirm" className={[ok && "is-ok", className].filter(Boolean).join(" ")}>
      {/* keyed: another method starts its own motion from the beginning */}
      <div key={kind} className={`ask ask--${kind}`}><Asking kind={kind} /></div>
      <Ly vb={KEY} className="fin">{C(48, 32, 24, "okline0")}{P("M37 33l8 8l15-17", "okline", true)}</Ly>
    </Picture>
  )
}
