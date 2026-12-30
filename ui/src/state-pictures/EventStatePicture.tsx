"use client"

// The pictures of the states of an event (before the start, a break, a hidden part, the finish, a closed part, a waiting
// application, no team, nothing solved): a window with tasks and one clear sign. Where the time is known, a ring shows the
// share that passed and the site puts its own live clock in the middle. A file of its own with its own styles, so a site
// that shows no event states does not load them.

import type { ReactNode } from "react"

import { Ly, Picture } from "./StatePicture"
import "./event-states.css"

export type EventState = "before" | "break" | "hidden" | "finished" | "closed" | "pending" | "noTeam" | "unsolved"

export type EventStateProps = {
  state: EventState
  /** How much of the wait has passed, 0..1 (before the start, a break, a hidden part). Without it there is no ring. */
  share?: number | null
  /** The site's live clock, shown in the ring: "HH:MM:SS", or <small>4 days</small> and "HH:MM". Text, so it is read aloud. */
  clock?: ReactNode
  /** The countdown before the start came to zero: the ring closes and the start sign turns solid. */
  reached?: boolean
  className?: string
}

const ROWS = [0, 1, 2, 3, 4]
const rowY = (i: number) => 52 + i * 35
const NAMES = [56, 44, 60, 38, 50]
const R = (x: number, y: number, w: number, h: number, rx: number, className: string) => <rect x={x} y={y} width={w} height={h} rx={rx} className={className} />
const P = (d: string, className: string) => <path d={d} className={className} />
const L = (x1: number, y1: number, x2: number, y2: number, className: string) => <line x1={x1} y1={y1} x2={x2} y2={y2} className={className} />
const C = (cx: number, cy: number, r: number, className: string) => <circle cx={cx} cy={cy} r={r} className={className} />

/** The window with tasks: its frame, then the rows the state gives. */
function Window({ x = 20, y = 8, w = 320, h = 214, children }: { x?: number; y?: number; w?: number; h?: number; children?: ReactNode }) {
  return (
    <>
      {R(x, y, w, h, 8, "body")}
      {L(x, y + 20, x + w, y + 20, "hair")}
      {C(x + 11, y + 10, 2.4, "fill")}
      {C(x + 20, y + 10, 2.4, "fill")}
      {L(x + 34, y + 10, x + 80, y + 10, "thick")}
      {children}
    </>
  )
}

const solidRow = (i: number, x = 46, y = rowY(i), length = NAMES[i]!, end = 296) => (
  <>
    {C(x, y, 7, "ln")}
    {L(x + 16, y, x + 16 + length, y, "thick")}
    {L(end, y, end + 24, y, "hair")}
  </>
)

const dashRow = (i: number) => (
  <>
    {C(46, rowY(i), 7, "dashring")}
    {R(62, rowY(i) - 4, NAMES[i]!, 8, 4, "dashbar")}
    {R(290, rowY(i) - 4, 30, 8, 4, "dashbar")}
  </>
)

const blurRow = (i: number) => (
  <>
    {C(44, rowY(i), 7, "sp-bar")}
    {R(58, rowY(i) - 6, NAMES[i]!, 12, 6, "sp-bar")}
    {R(280, rowY(i) - 6, 42, 12, 6, "sp-bar")}
  </>
)

const Halo = ({ cx = 180, cy = 125, r = 60 }: { cx?: number; cy?: number; r?: number }) => <g className="br">{C(cx, cy, r, "halo")}</g>

function Ring({ share }: { share: number }) {
  return (
    <>
      {C(180, 125, 80, "sign track")}
      <circle cx={180} cy={125} r={80} className="arc" pathLength={100} strokeDasharray={`${share * 100} 100`} transform="rotate(-90 180 125)" />
    </>
  )
}

const PLAY = "M166.5 102.05L205.65 125L166.5 147.95Z"
const EYE = "M133.8 125C147.45 104 163.2 96.65 180 96.65S214.65 106.1 226.2 125C212.55 146 196.8 153.35 180 153.35S145.35 143.9 133.8 125Z"
const EYE_SMALL = "M161.52 85C166.98 76.6 173.28 73.66 180 73.66S193.86 77.44 198.48 85C193.02 93.4 186.72 96.34 180 96.34S166.14 92.56 161.52 85Z"

function drawing(state: EventState, share: number | null, reached: boolean): ReactNode {
  const timed = share !== null
  switch (state) {
    case "before": {
      const solid = reached ? ROWS.length : timed ? Math.floor(share * ROWS.length) : 0
      return (
        <Window>
          {ROWS.map((i) => <g key={i}>{i < solid ? solidRow(i) : dashRow(i)}</g>)}
          {timed || reached ? <Ring share={reached ? 1 : share!} /> : <><Halo />{C(180, 125, 60, "sign")}</>}
          {(reached || !timed) && P(PLAY, "mark")}
        </Window>
      )
    }
    case "break":
      return (
        <Window>
          {ROWS.map((i) => <g key={i} className="pale">{solidRow(i)}</g>)}
          {timed ? <Ring share={share} /> : <><Halo />{C(180, 125, 60, "sign")}</>}
          <g className="fade">
            {timed
              ? <>{R(173.7, 75.9, 4.05, 16.2, 0.9, "mark")}{R(182.25, 75.9, 4.05, 16.2, 0.9, "mark")}</>
              : <>{R(161.1, 100.7, 12.15, 48.6, 2.7, "mark")}{R(186.75, 100.7, 12.15, 48.6, 2.7, "mark")}</>}
          </g>
        </Window>
      )
    case "hidden":
      return (
        <Window>
          {ROWS.map((i) => <g key={i}>{blurRow(i)}</g>)}
          {timed ? (
            <>
              <Ring share={share} />
              {P(EYE_SMALL, "sign")}{C(180, 85, 5.46, "sign0")}{C(180, 85, 2.1, "mark")}
              {L(166.56, 97.6, 193.44, 72.4, "cut")}{L(166.56, 97.6, 193.44, 72.4, "strike0")}
            </>
          ) : (
            <>
              {C(180, 125, 60, "sign")}
              {P(EYE, "sign")}{C(180, 125, 13.65, "sign0")}{C(180, 125, 5.25, "mark")}
              {L(146.4, 156.5, 213.6, 93.5, "cut")}
              <line x1={146.4} y1={156.5} x2={213.6} y2={93.5} className="strike" pathLength={1} />
            </>
          )}
        </Window>
      )
    case "finished":
      return (
        <>
          <Window x={22} y={40} w={224} h={156}>
            {[84, 113, 142, 171].map((y, i) => (
              <g key={y}>
                {solidRow(i, 48, y, [75.2, 63.92, 97.76, 86.48][i]!, 204)}
                <path d={`M44 ${y}l3 3l6-6`} className={`ln2 tick t${i}`} pathLength={1} />
              </g>
            ))}
          </Window>
          <g className="win">
            {P("M228 70H320V100C320 130 300 146 274 146C248 146 228 130 228 100Z", "sign")}
            {P("M228 82H212C212 106 220 116 234 118M320 82H336C336 106 328 116 314 118", "sign0")}
            {L(274, 146, 274, 172, "mk2")}
            {P("M248 192C248 178 258 172 274 172C290 172 300 178 300 192Z", "sign")}
            {P("M274 86l6 12l13 2l-9.5 9l2.5 13l-12-6.5l-12 6.5l2.5-13l-9.5-9l13-2z", "mark")}
          </g>
        </>
      )
    case "closed":
      return (
        <>
          <Window x={34} y={24} w={250} h={174}>
            <g className="pale">
              {[68, 100, 132, 164].map((y, i) => <g key={y}>{solidRow(i, 62, y, i % 2 ? 96.6 : 109.2, 240)}</g>)}
            </g>
          </Window>
          <g className="lock">
            {P("M267 158v-14a19 19 0 0 1 38 0v14", "ln2")}
            {R(254, 156, 64, 52, 8, "body")}
            {R(260, 162, 52, 40, 5, "hair")}
            {P("M282.5 184a7 7 0 1 1 7 0l3 12h-13z", "red")}
          </g>
        </>
      )
    case "pending":
      return (
        <>
          {R(84, 14, 150, 204, 8, "body")}
          {L(104, 40, 170, 40, "thick")}
          {[64, 104, 144].map((y, i) => (
            <g key={y}>
              {L(104, y, 142, y, "hair")}
              {R(104, y + 8, 110, 18, 4, "ln")}
              {L(112, y + 17, [176, 152, 164][i]!, y + 17, "thick")}
            </g>
          ))}
          {C(240, 160, 50, "sign")}
          {L(222, 130, 258, 130, "mk2")}
          {L(222, 190, 258, 190, "mk2")}
          {P("M226 130C226 148 236 152 240 160C244 152 254 148 254 130M226 190C226 172 236 168 240 160C244 168 254 172 254 190", "sign0")}
          {P("M231 140H249C247 148 243 151 240 156C237 151 233 148 231 140Z", "mark sandT")}
          {P("M228 188C230 178 236 176 240 172C244 176 250 178 252 188Z", "mark sandB")}
          {L(240, 157, 240, 171, "ln2 stream")}
        </>
      )
    case "noTeam":
      return (
        <>
          {R(24, 42, 312, 152, 10, "body")}
          {L(46, 68, 130, 68, "thick")}
          {L(24, 90, 336, 90, "hair")}
          {C(86, 134, 30, "sign")}
          {C(86, 126, 9, "sign0")}
          {P("M70 152a16 15 0 0 1 32 0", "sign0")}
          {L(62, 178, 110, 178, "thick")}
          {[180, 274].map((x, i) => (
            <g key={x}>
              {C(x, 134, 30, "slot")}
              <g className={`plus p${i}`}>{P(`M${x - 12} 134h24M${x} 122v24`, "cross-sign")}</g>
              {R(x - 24, 174, 48, 8, 4, "dashbar")}
            </g>
          ))}
        </>
      )
    case "unsolved":
      return (
        <>
          {[0, 1, 2, 3].map((i) => {
            const y = 18 + i * 50
            return (
              <g key={i}>
                {R(40, y, 280, 42, 8, "body")}
                {C(70, y + 21, 13, i === 0 ? "slot first" : "empty")}
                {L(98, y + 16, [228, 198, 248, 182][i]!, y + 16, "thick")}
                {L(98, y + 28, [178, 218, 188, 158][i]!, y + 28, "hair")}
                {R(276, y + 16, 26, 10, 5, "dashbar")}
              </g>
            )
          })}
          <Halo cx={70} cy={39} r={13} />
        </>
      )
  }
}

const TIMED: readonly EventState[] = ["before", "break", "hidden"]

export function EventStatePicture({ state, share, clock, reached = false, className }: EventStateProps) {
  const passed = TIMED.includes(state) && typeof share === "number" && Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : null
  const zero = state === "before" && reached
  // Both views have one box, so switching between them never moves the page.
  return (
    <div className={["event-state", className].filter(Boolean).join(" ")}>
      <Picture name="event" className={[`state-pic--${state}`, passed === null && !zero && "is-untimed"].filter(Boolean).join(" ")}>
        <Ly>{drawing(state, passed, zero)}</Ly>
      </Picture>
      {passed !== null && !zero && clock != null && <div className={state === "before" ? "event-state__clock" : "event-state__clock event-state__clock--low"}>{clock}</div>}
    </div>
  )
}
