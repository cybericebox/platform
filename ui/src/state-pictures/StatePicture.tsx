"use client"

// The state pictures of every frontend (404, no access, server unavailable, load failed, dead link, mail sent, confirm it is you, empty section, nothing found).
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

export function Picture({ name, className, children }: { name: string; className?: string; children: ReactNode }) {
  const ref = usePaused()
  return (
    <div ref={ref} aria-hidden="true" data-state-picture={name} className={["state-pic", `state-pic--${name}`, className].filter(Boolean).join(" ")}>
      {children}
    </div>
  )
}

export const Ly = ({ vb = FULL, className, children }: { vb?: string; className?: string; children: ReactNode }) => (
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

/* Server unavailable: your window, a broken way, the server. A request dies in the break and one light of the server
   tries to come on. Two compositions: wide, and a tall one for a phone (state-pictures.css shows one of them). */
function Rack({ x, y, w, unit }: { x: number; y: number; w: number; unit: number }) {
  return (
    <>
      {R(x - 8, y - 8, w + 16, unit * 3 + 32, 8, "body")}
      {[0, 1, 2].map((i) => {
        const top = y + i * (unit + 8)
        return (
          <g key={i}>
            {R(x, top, w, unit, 5, "body")}
            {C(x + 14, top + unit / 2, 4, "offdot")}
            {C(x + 28, top + unit / 2, 4, "offdot")}
            {[0, 1, 2, 3, 4, 5].map((k) => <line key={k} x1={x + w - 18 - k * 9} y1={top + unit * 0.3} x2={x + w - 18 - k * 9} y2={top + unit * 0.7} className="hair" />)}
          </g>
        )
      })}
      {L(x + 6, y + unit * 3 + 24, x + 6, y + unit * 3 + 38, "ln")}
      {L(x + w - 6, y + unit * 3 + 24, x + w - 6, y + unit * 3 + 38, "ln")}
    </>
  )
}

/* the browser window of the person */
function Page({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <>
      {R(x, y, w, h, 8, "body")}
      {L(x, y + 18, x + w, y + 18, "hair")}
      {C(x + 10, y + 9, 2.4, "fill")}
      {C(x + 19, y + 9, 2.4, "fill")}
      {L(x + 16, y + 36, x + w - 30, y + 36, "thick")}
      {L(x + 16, y + 50, x + w - 16, y + 50, "hair")}
    </>
  )
}

function Lamp({ vb, x, y }: { vb: string; x: number; y: number }) {
  return (
    <Ly vb={vb} className="lamp">
      {C(x, y, 5, "redfill")}
      {C(x, y, 11, "red2")}
    </Ly>
  )
}

const TALL = "0 0 260 340"

export function ServerDownPicture({ className }: { className?: string }) {
  return (
    <>
      <Picture name="server" className={className}>
        <Ly>
          <Page x={14} y={70} w={108} h={84} />
          {L(122, 112, 152, 112, "ln2")}{L(152, 103, 152, 121, "red2")}{L(194, 103, 194, 121, "red2")}{L(194, 112, 224, 112, "hair")}
          {L(0, 214, 360, 214, "hair")}
        </Ly>
        <Ly><Rack x={232} y={42} w={104} unit={40} /></Ly>
        <Ly className="req">{L(98, 112, 110, 112, "trail far")}{L(108, 112, 120, 112, "trail")}{C(122, 112, 8, "fill2")}</Ly>
        <Ly className="burst">{C(176, 112, 17, "red2")}{L(176, 84, 176, 92, "red2")}{L(176, 132, 176, 140, "red2")}{L(196, 92, 190, 98, "red2")}{L(190, 126, 196, 132, "red2")}</Ly>
        <Ly className="hitx">{L(166, 105, 180, 119, "red2")}{L(180, 105, 166, 119, "red2")}</Ly>
        <Lamp vb={FULL} x={246} y={110} />
      </Picture>
      <Picture name="server-tall" className={className}>
        <Ly vb={TALL}>
          <Page x={55} y={8} w={150} h={84} />
          {L(130, 92, 130, 114, "ln2")}{L(121, 114, 139, 114, "red2")}{L(121, 150, 139, 150, "red2")}{L(130, 150, 130, 170, "hair")}
          {L(0, 326, 260, 326, "hair")}
        </Ly>
        <Ly vb={TALL}><Rack x={50} y={178} w={160} unit={36} /></Ly>
        <Ly vb={TALL} className="req">{L(130, 68, 130, 80, "trail far")}{L(130, 78, 130, 90, "trail")}{C(130, 94, 8, "fill2")}</Ly>
        <Ly vb={TALL} className="burst">{C(130, 132, 17, "red2")}{L(102, 132, 110, 132, "red2")}{L(150, 132, 158, 132, "red2")}{L(110, 112, 116, 118, "red2")}{L(144, 146, 150, 152, "red2")}</Ly>
        <Ly vb={TALL} className="hitx">{L(123, 125, 137, 139, "red2")}{L(137, 125, 123, 139, "red2")}</Ly>
        <Lamp vb={TALL} x={64} y={240} />
      </Picture>
    </>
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

/* A link that no longer works (invalid, used, expired): a chain torn in the middle, the last link of one half is open.
   The halves come together, touch and spring back. A load that failed is the torn page, never this.
   A link seen from the front and a link seen from its edge take turns, each drawn from its own left end. */
const FRONT_LINK = "M22-22H56a22 22 0 0 1 0 44H22a22 22 0 0 1 0-44ZM22-12a12 12 0 0 0 0 24H56a12 12 0 0 0 0-24Z"
const OPEN_LINK = "M22-22H56a22 22 0 0 1 0 44H22C12 22 4 19.5-5 15.5L-1.5 5.9C5 9.1 13 12 22 12H56a12 12 0 0 0 0-24H22C13-12 5-9.1-1.5-5.9L-5-15.5C4-19.5 12-22 22-22Z"
const EDGE_LINK = "M9.5-9.5H54.5a9.5 9.5 0 0 1 0 19H9.5a9.5 9.5 0 0 1 0-19ZM9.5-3a3 3 0 0 0 0 6H54.5a3 3 0 0 0 0-6Z"
const SPARKS = ["M-1-27v-12M-15-24l-6-10M13-24l6-10", "M-1 27v12M-15 24l-6 10M13 24l6 10"]
const ALONG = "translate(180 115) rotate(-24)"

const Link = ({ x, d }: { x: number; d: string }) => <path transform={`translate(${x} 0)`} d={d} className="body" fillRule="evenodd" />

/* One half, from the break outwards. A front link passes through the edge links: over their far side and under the near
   one, which is drawn once more on top, cut to itself by its own viewport. */
function ChainHalf({ front, open, edges }: { front?: number; open?: boolean; edges: number[] }) {
  return (
    <>
      {edges.map((x) => <Link key={x} x={x} d={EDGE_LINK} />)}
      {open && <Link x={11} d={OPEN_LINK} />}
      {front !== undefined && <Link x={front} d={FRONT_LINK} />}
      {edges.map((x) => <svg key={x} x={x - 2} y={2.35} width={68} height={9} viewBox="-2 2.35 68 9"><path d={EDGE_LINK} className="body" fillRule="evenodd" /></svg>)}
    </>
  )
}

export function DeadLinkPicture({ className }: { className?: string }) {
  return (
    <Picture name="deadlink" className={className}>
      <Ly className="chain c0"><g transform={`${ALONG} scale(-1 1)`}><ChainHalf edges={[11, 122.4]} front={59.7} /></g></Ly>
      <Ly className="chain c1"><g transform={ALONG}><ChainHalf open edges={[73.7]} front={122.4} /></g></Ly>
      <Ly className="sparks"><g transform={ALONG}>{SPARKS.map((d) => <path key={d} d={d} className="red" />)}</g></Ly>
    </Picture>
  )
}

/* The pictures drawn on one sheet of their own (360 by 200): state-pictures.css gives them their strokes and movements. */
const SHEET = "0 0 360 200"

/* A letter was sent: the envelope flies, speed lines behind it. */
export function MailPicture({ className }: { className?: string }) {
  return (
    <Picture name="mail" className={["state-pic--sheet", className].filter(Boolean).join(" ")}>
      <Ly vb={SHEET}>
        <path className="guide" d="M46 166C92 172 118 156 124 138" />
        <circle className="body" cx="38" cy="166" r="5" />
        <path className="guide" d="M262 74C284 58 298 56 310 52" />
        <circle className="ghost" cx="318" cy="50" r="7" />
        <path className="ice whoosh" d="M54 96h40M40 116h46" />
        <g className="mail-fly">
        <rect className="body" x="112" y="58" width="148" height="96" rx="8" />
        <path className="ice" d="M112 66l74 54 74-54" />
        <path className="hair" d="M114 150l52-44M258 150l-52-44" />
        </g>
      </Ly>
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

/* An empty section: dashed places for what will be there (a dashed outline drops into the first one and dissolves),
   or the axes of a chart with the outline of the missing data going back into them. Nothing here invites a click. */
export type EmptyKind = "cards" | "table" | "list" | "columns" | "bars" | "line" | "area" | "donut" | "search" | "brain" | "labs" | "doc" | "form" | "hints"

const EMPTY = "0 0 340 165"

/* Not connected: the plug of the platform reaches for the socket, what is behind it lights up for a moment, and it slips out. */
function Unplugged({ children, lit }: { children: ReactNode; lit: ReactNode }) {
  return (
    <>
      <Ly vb={EMPTY} className="plug">
        {L(80, 82, 146, 82, "ln")}
        {R(146, 73, 18, 18, 4, "body")}
        {L(164, 78, 172, 78, "ln2")}{L(164, 86, 172, 86, "ln2")}
      </Ly>
      <Ly vb={EMPTY}>
        {R(10, 40, 100, 84, 8, "body")}
        {L(10, 56, 110, 56, "hair")}
        {C(19, 48, 1.6, "offdot")}{C(26, 48, 1.6, "offdot")}{C(33, 48, 1.6, "offdot")}
        {L(22, 72, 62, 72, "thick")}{L(22, 86, 88, 86, "hair")}{L(22, 96, 76, 96, "hair")}{L(22, 106, 82, 106, "hair")}
        {R(200, 70, 14, 24, 4, "body")}{L(200, 78, 205, 78, "ln2")}{L(200, 86, 205, 86, "ln2")}
        {L(214, 82, 230, 82, "ln")}
        {children}
      </Ly>
      <Ly vb={EMPTY} className="wake">{lit}</Ly>
    </>
  )
}

/* Empty sections and empty charts: dashed places for what will be there. Nothing here invites a click. */
const DRAWINGS = {
  cards: (
    <>
      <rect className="ln" x="36" y="34" width="84" height="118" rx="8" />
      <rect className="hair" x="46" y="44" width="64" height="44" rx="4" />
      <path className="seg" d="M46 106h40" />
      <path className="hair" d="M46 122h64M46 134h52" />
      <rect className="ln" x="138" y="34" width="84" height="118" rx="8" />
      <rect className="hair" x="148" y="44" width="64" height="44" rx="4" />
      <path className="seg" d="M148 106h40" />
      <path className="hair" d="M148 122h64M148 134h52" />
      <rect className="ghost" x="240" y="34" width="84" height="118" rx="8" />
      <rect className="plan" x="250" y="44" width="64" height="44" rx="4" />
      <path className="segg" d="M250 106h40" />
      <path className="plan" d="M250 122h64M250 134h52" />
      <g className="drop">
      <rect className="mv" x="240" y="34" width="84" height="118" rx="8" />
      </g>
    </>
  ),
  table: (
    <>
      <path className="ln" d="M28 46H332" />
      <path className="seg" d="M40 34h46M186 34h36M270 34h30" />
      <path className="hair" d="M28 94H332" />
      <rect className="plan" x="40" y="71" width="110" height="10" rx="5" />
      <rect className="plan" x="186" y="71" width="54" height="10" rx="5" />
      <rect className="plan" x="270" y="71" width="46" height="10" rx="5" />
      <path className="hair" d="M28 132H332" />
      <rect className="plan" x="40" y="109" width="110" height="10" rx="5" />
      <rect className="plan" x="186" y="109" width="54" height="10" rx="5" />
      <rect className="plan" x="270" y="109" width="46" height="10" rx="5" />
      <path className="hair" d="M28 170H332" />
      <rect className="plan" x="40" y="147" width="110" height="10" rx="5" />
      <rect className="plan" x="186" y="147" width="54" height="10" rx="5" />
      <rect className="plan" x="270" y="147" width="46" height="10" rx="5" />
      <g className="slide">
      <rect className="mv" x="30" y="60" width="300" height="30" rx="6" />
      </g>
    </>
  ),
  list: (
    <>
      <circle className="ln" cx="62" cy="44" r="18" />
      <circle className="hair" cx="62" cy="39" r="5" />
      <path className="hair" d="M52 56c0-13 20-13 20 0" />
      <path className="seg" d="M96 38h136" />
      <path className="hair" d="M96 53h196" />
      <path className="sheet" d="M30 72H330" />
      <circle className="ln" cx="62" cy="100" r="18" />
      <circle className="hair" cx="62" cy="95" r="5" />
      <path className="hair" d="M52 112c0-13 20-13 20 0" />
      <path className="seg" d="M96 94h112" />
      <path className="hair" d="M96 109h170" />
      <path className="sheet" d="M30 128H330" />
      <circle className="plan" cx="62" cy="156" r="18" />
      <path className="plan" d="M96 150h112" />
      <path className="plan" d="M96 165h170" />
      <path className="sheet" d="M30 184H330" />
      <g className="drop">
      <rect className="mv" x="36" y="134" width="288" height="44" rx="8" />
      </g>
    </>
  ),
  search: (
    <>
      <path className="hair" d="M28 60H332" />
      <rect className="plan" x="40" y="37" width="108" height="10" rx="5" />
      <rect className="plan" x="188" y="37" width="54" height="10" rx="5" />
      <rect className="plan" x="268" y="37" width="46" height="10" rx="5" />
      <path className="hair" d="M28 106H332" />
      <rect className="plan" x="40" y="83" width="108" height="10" rx="5" />
      <rect className="plan" x="188" y="83" width="54" height="10" rx="5" />
      <rect className="plan" x="268" y="83" width="46" height="10" rx="5" />
      <path className="hair" d="M28 152H332" />
      <rect className="plan" x="40" y="129" width="108" height="10" rx="5" />
      <rect className="plan" x="188" y="129" width="54" height="10" rx="5" />
      <rect className="plan" x="268" y="129" width="46" height="10" rx="5" />
      <path className="hair" d="M28 198H332" />
      <rect className="plan" x="40" y="175" width="108" height="10" rx="5" />
      <rect className="plan" x="188" y="175" width="54" height="10" rx="5" />
      <rect className="plan" x="268" y="175" width="46" height="10" rx="5" />
      <g className="seek">
      <circle className="glass" cx="180" cy="100" r="50" />
      <circle className="hair" cx="180" cy="100" r="42" />
      <path className="plan" d="M166 100h28" />
      <path className="grip" d="M217 137l38 38" />
      </g>
    </>
  ),
  labs: (
    <>
      <g className="push">
      <rect className="body" x="26" y="58" width="104" height="86" rx="8" />
      <path className="hair" d="M26 76H130" />
      <circle className="check" cx="38" cy="67" r="2.5" />
      <circle className="check" cx="48" cy="67" r="2.5" />
      <path className="seg" d="M42 96h44" />
      <path className="hair" d="M42 112h66M42 124h52" />
      <path className="ln" d="M130 101H150" />
      <rect className="body" x="150" y="92" width="18" height="18" rx="4" />
      <path className="ice" d="M168 96h10M168 106h10" />
      </g>
      <rect className="body" x="196" y="92" width="14" height="18" rx="4" />
      <path className="ln" d="M210 101H236M236 101L268 66M236 101L300 112M236 101L262 148" />
      <circle className="body" cx="236" cy="101" r="5" />
      <circle className="body" cx="268" cy="66" r="15" />
      <circle className="body" cx="300" cy="112" r="15" />
      <circle className="body" cx="262" cy="148" r="15" />
      <circle className="dotice" cx="268" cy="66" r="3" />
      <circle className="dotice" cx="300" cy="112" r="3" />
      <circle className="dotice" cx="262" cy="148" r="3" />
    </>
  ),
  columns: (
    <>
      <path className="ln" d="M40 20V164H330" />
      <path className="guide" d="M40 56H330M40 92H330M40 128H330" />
      <rect className="ghost sp-up g0" x="62" y="118" width="28" height="46" rx="3" />
      <rect className="ghost sp-up g1" x="116" y="82" width="28" height="82" rx="3" />
      <rect className="ghost sp-up g2" x="170" y="102" width="28" height="62" rx="3" />
      <rect className="ghost sp-up g3" x="224" y="52" width="28" height="112" rx="3" />
      <rect className="ghost sp-up g4" x="278" y="90" width="28" height="74" rx="3" />
    </>
  ),
  bars: (
    <>
      <path className="ln" d="M96 20V180" />
      <path className="seg" d="M34 38h44" />
      <rect className="ghost growx g0" x="96" y="29" width="210" height="18" rx="3" />
      <path className="seg" d="M34 74h44" />
      <rect className="ghost growx g1" x="96" y="65" width="160" height="18" rx="3" />
      <path className="seg" d="M34 110h44" />
      <rect className="ghost growx g2" x="96" y="101" width="120" height="18" rx="3" />
      <path className="seg" d="M34 146h44" />
      <rect className="ghost growx g3" x="96" y="137" width="70" height="18" rx="3" />
    </>
  ),
  line: (
    <>
      <path className="ln" d="M40 20V164H330" />
      <path className="guide" d="M40 56H330M40 92H330M40 128H330" />
      <path className="ghost march" d="M54 132L108 90L162 112L216 62L270 96L316 46" />
      <circle className="node" cx="54" cy="132" r="4.5" />
      <circle className="node" cx="108" cy="90" r="4.5" />
      <circle className="node" cx="162" cy="112" r="4.5" />
      <circle className="node" cx="216" cy="62" r="4.5" />
      <circle className="node" cx="270" cy="96" r="4.5" />
      <circle className="node" cx="316" cy="46" r="4.5" />
    </>
  ),
  area: (
    <>
      <path className="ln" d="M40 20V164H330" />
      <path className="guide" d="M40 56H330M40 92H330M40 128H330" />
      <path className="wash breathe" d="M54 132C90 90 130 82 162 108S226 58 262 76S300 58 316 46V164H54Z" />
      <path className="ghost march" d="M54 132C90 90 130 82 162 108S226 58 262 76S300 58 316 46" />
    </>
  ),
  donut: (
    <>
      <circle className="plan" cx="180" cy="100" r="72" />
      <circle className="plan" cx="180" cy="100" r="44" />
      <path className="wash" d="M180 28A72 72 0 0 1 248 122L222 114A44 44 0 0 0 180 56Z" />
      <path className="ice breathe" d="M180 28A72 72 0 0 1 248 122L222 114A44 44 0 0 0 180 56Z" />
      <path className="axis" d="M180 12V188" />
    </>
  ),
  form: (
    <>
      <rect className="body" x="84" y="14" width="192" height="172" rx="8"/><path className="seg" d="M104 36h80"/><path className="hair" d="M104 58h56"/><rect className="hair" x="104" y="66" width="152" height="22" rx="4"/><path className="ice" d="M112 77h64"/><path className="hair" d="M104 106h72"/><rect className="ln" x="104" y="116" width="14" height="14" rx="3"/><path className="ice" d="M107 123l3 3l5-6"/><path className="hair" d="M126 123h80"/><path className="plan" d="M104 148h48"/><rect className="plan" x="104" y="156" width="152" height="22" rx="4"/><g className="drop"><rect className="mv" x="100" y="152" width="160" height="30" rx="8"/></g>
    </>
  ),
}
const isSheet = (kind: EmptyKind): kind is keyof typeof DRAWINGS => kind in DRAWINGS

const LOBES = "M280 42c-8-9-23-7-27 4c-13 0-20 12-15 23c-10 7-9 23 2 28c-1 13 12 21 23 16c5 8 13 8 17 2c4 6 12 6 17-2c11 5 24-3 23-16c11-5 12-21 2-28c5-11-2-23-15-23c-4-11-19-13-27-4Z"
const NODES = [[300, 64], [310, 82], [298, 104]] as const

function emptyDrawing(kind: Exclude<EmptyKind, keyof typeof DRAWINGS>) {
  switch (kind) {
    case "brain":
      return (
        <Unplugged lit={<>{L(280, 64, 296, 64, "ln2")}{L(280, 82, 306, 82, "ln2")}{P("M280 94h8l8 7", "ln2")}{NODES.map(([x, y]) => <circle key={y} cx={x} cy={y} r={3.5} className="fill2" />)}</>}>
          {P(LOBES, "body")}
          {L(280, 42, 280, 115, "hair")}
          {P("M264 56c7 0 9 4 9 9M246 72c8-2 13 1 14 8M252 98c3-7 9-9 15-6", "hair")}
          {L(280, 64, 296, 64, "hair")}{L(280, 82, 306, 82, "hair")}{P("M280 94h8l8 7", "hair")}
          {NODES.map(([x, y]) => <circle key={y} cx={x} cy={y} r={3.5} className="node" />)}
        </Unplugged>
      )
    case "hints":
      // No light on the way: the lamp flickers, a stretch of the path to the flag shows for a moment, and it is dark again.
      return (
        <>
          <Ly vb={EMPTY}>
            {P("M84 112V92H54M128 140V154H98M214 112V92H242M262 138V154H292", "plan")}
            {P("M28 138H84V112H128V140H170V112H214V138H262V112H306", "guide")}
            {C(28, 138, 5, "node")}
            {L(306, 112, 306, 78, "ln")}
            {P("M306 78h22l-6 7l6 7h-22", "body")}
          </Ly>
          <Ly vb={EMPTY} className="glow">
            {P("M157 64L104 158H236L183 64Z", "areafill")}
            {P("M128 112V140H170V112H214V138", "ln2")}
          </Ly>
          <Ly vb={EMPTY}>
            {L(170, 0, 170, 18, "ln")}
            {P("M161 34c0 7-10 10-10 22a19 19 0 0 0 38 0c0-12-10-15-10-22Z", "body")}
            {R(160, 18, 20, 16, 3, "body")}
            {L(160, 26, 180, 26, "hair")}
            {P("M166 34v14l-4 7l4 4l4-6l4 6l4-4l-4-7V34", "hair")}
          </Ly>
          <Ly vb={EMPTY} className="glow">
            {P("M161 34c0 7-10 10-10 22a19 19 0 0 0 38 0c0-12-10-15-10-22Z", "areafill")}
            {P("M162 55l4 4l4-6l4 6l4-4", "ln2")}
            {L(140, 56, 132, 56, "ln2")}{L(200, 56, 208, 56, "ln2")}{L(144, 38, 138, 33, "ln2")}{L(196, 38, 202, 33, "ln2")}
          </Ly>
        </>
      )
    case "doc":
      // What is said on the left becomes lines of the page on the right.
      return (
        <>
          <Ly vb={EMPTY}>
            {R(196, 12, 116, 142, 8, "sheet")}
            {R(210, 28, 60, 10, 4, "plan")}
            {[54, 70, 86, 110, 126].map((y, i) => <rect key={y} x={210} y={y} width={[88, 72, 80, 88, 56][i]} height={7} rx={3} className="plan" />)}
            {P("M38 34h104a10 10 0 0 1 10 10v34a10 10 0 0 1-10 10H62l-14 13V88H38a10 10 0 0 1-10-10V44a10 10 0 0 1 10-10Z", "body")}
            {L(44, 54, 126, 54, "thick")}{L(44, 68, 100, 68, "thick")}
          </Ly>
          {[0, 1, 2].map((i) => <Ly key={i} vb={EMPTY} className={`word w${i}`}>{L(214, 57.5 + i * 16, 214 + [80, 64, 72][i], 57.5 + i * 16, "ln2")}</Ly>)}
        </>
      )
  }
}

export function EmptyPicture({ kind, className }: { kind: EmptyKind; className?: string }) {
  const sheet = isSheet(kind)
  return (
    <Picture name="empty" className={[`state-pic--${kind}`, sheet && "state-pic--sheet", className].filter(Boolean).join(" ")}>
      {isSheet(kind) ? <Ly vb={SHEET}>{DRAWINGS[kind]}</Ly> : emptyDrawing(kind)}
    </Picture>
  )
}
