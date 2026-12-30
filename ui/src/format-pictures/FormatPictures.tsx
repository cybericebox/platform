// The pictures of the choices of «Формат участі»: who competes and where the event is held. Flat thin lines of the
// family of the state pictures, decorative: the words stand beside them. Colours are tokens (format-pictures.css).

import type { ReactNode } from "react"

import "./format-pictures.css"

const Picture = ({ children }: { children: ReactNode }) => <svg className="format-pic" viewBox="0 0 240 120" aria-hidden="true" focusable="false">{children}</svg>
const floor = <line x1="12" y1="108" x2="228" y2="108" className="axis" />

/** Head and shoulders standing on the line y + 30. */
const person = (x: number, y: number) => <g key={`${x}-${y}`}><circle cx={x} cy={y} r="8" className="pbody" /><path d={`M${x - 13} ${y + 30}v-6a13 13 0 0 1 26 0v6`} className="ln" /></g>

/** A table of results with one row lit. */
function board(x: number, y: number, rows: number, lit: number) {
  const w = 96
  return <>
    <rect x={x} y={y} width={w} height={rows * 18 + 22} rx="5" className="pbody" />
    <rect x={x + 8} y={y + 7} width={w - 16} height="5" rx="2.5" className="headcell" />
    {Array.from({ length: rows }, (_, row) => {
      const top = y + 18 + row * 18, on = row === lit
      return <g key={row}>
        {on && <rect x={x + 5} y={top} width={w - 10} height="15" rx="3" className="lit" />}
        <circle cx={x + 13} cy={top + 7.5} r="2.5" className={on ? "icedot" : "offdot"} />
        <line x1={x + 21} y1={top + 7.5} x2={x + w - 30} y2={top + 7.5} className={on ? "ln2" : "hair"} />
        <line x1={x + w - 20} y1={top + 7.5} x2={x + w - 11} y2={top + 7.5} className={on ? "ln2" : "hair"} />
      </g>
    })}
  </>
}

const link = (from: number, to: number, y: number) => <><path d={`M${from} ${y}H${to}`} className="ln2" /><circle cx={from} cy={y} r="2.5" className="icedot" /></>

export const TeamsPicture = () => <Picture>
  {floor}{[30, 58, 86].map((x) => person(x, 56))}
  <path d="M15 94v4h86v-4" className="hair" />{link(104, 126, 70)}{board(126, 26, 3, 1)}
</Picture>

/* Who sees the results table: all and guests, the participants, the staff only. */
const guest = (x: number, y: number) => <g key={`g${x}`}><circle cx={x} cy={y} r="8" className="pbody dashed-link" /><path d={`M${x - 13} ${y + 30}v-6a13 13 0 0 1 26 0v6`} className="ln dashed-link" /></g>
const barrier = (x: number) => <path d={`M${x} 22v80`} className="hair dashed-link" />

export const EveryonePicture = () => <Picture>
  {floor}<path d="M92 20a44 44 0 0 1 64 0" className="ln2 dashed-link" />
  {[26, 56].map((x) => person(x, 74))}{link(70, 76, 86)}{board(76, 28, 3, 1)}
  <path d="M172 86h16" className="ln2" />{guest(210, 74)}
</Picture>

export const MembersPicture = () => <Picture>
  {floor}{[20, 46, 72].map((x) => person(x, 56))}{link(86, 100, 70)}{board(100, 26, 3, 1)}
  {barrier(208)}<g opacity=".32">{person(225, 56)}</g>
</Picture>

export const StaffOnlyPicture = () => <Picture>
  {floor}<g opacity=".32">{[22, 50].map((x) => person(x, 56))}</g>{barrier(76)}
  {person(100, 56)}{link(116, 132, 70)}{board(132, 26, 3, -1)}
  <rect x="170" y="56" width="22" height="18" rx="3" className="pbody" /><path d="M174 56v-4a7 7 0 0 1 14 0v4M181 63v4" className="ln" />
</Picture>

export const SoloPicture = () => <Picture>{floor}{person(62, 56)}{link(84, 122, 70)}{board(122, 44, 1, 0)}</Picture>

/** At home: a house, a person at a laptop, the signal going out. */
export const OnlinePicture = () => <Picture>
  {floor}<path d="M52 108V52L112 16l60 36v56" className="ln" />{person(96, 58)}
  <rect x="122" y="72" width="30" height="20" rx="2" className="pbody" /><line x1="115" y1="95" x2="159" y2="95" className="ln" />
  <path d="M86 95h29M92 95v13M162 95v13" className="hair" />
  <path d="M186 46a14 14 0 0 1 14 14M186 34a26 26 0 0 1 26 26" className="ln2" /><circle cx="186" cy="60" r="2.5" className="icedot" />
</Picture>

const desk = (x: number, half: number, y: number) => <>
  <rect x={x - half} y={y} width={half * 2} height="5" rx="2.5" className="pbody" />
  <path d={`M${x - half + 6} ${y + 5}V108M${x + half - 6} ${y + 5}V108`} className="hair" />
</>
const seated = (x: number, y: number) => <><circle cx={x} cy={y} r="7" className="pbody" /><path d={`M${x - 11} ${y + 22}v-3a11 11 0 0 1 22 0v3`} className="ln" /></>

/** A hall: the screen on the wall, people at their desks. */
export const OnsitePicture = () => <Picture>
  {floor}<rect x="16" y="10" width="208" height="98" rx="6" className="hair" />
  <rect x="84" y="18" width="72" height="24" rx="3" className="pbody" /><line x1="94" y1="26" x2="146" y2="26" className="ln2" /><line x1="94" y1="33" x2="128" y2="33" className="hair" />
  {[58, 120, 182].map((x) => <g key={x}>{seated(x, 62)}{desk(x, 24, 84)}<rect x={x + 6} y="72" width="16" height="12" rx="1.5" className="pbody" /></g>)}
</Picture>

/** Both: desks of a hall on one side, a home on the other, one line between them. */
export const HybridPicture = () => <Picture>
  {floor}<rect x="14" y="30" width="104" height="78" rx="6" className="hair" />
  {[42, 90].map((x) => <g key={x}>{seated(x, 60)}{desk(x, 20, 82)}</g>)}
  <path d="M154 108V62l36-24 36 24v46" className="ln" />{seated(180, 68)}
  <rect x="194" y="78" width="18" height="12" rx="1.5" className="pbody" /><line x1="166" y1="91" x2="216" y2="91" className="ln" />
  <path d="M66 30C66 8 190 8 190 38" className="ln2 dashed-link" /><circle cx="66" cy="30" r="3" className="icedot" /><circle cx="190" cy="38" r="3" className="icedot" />
</Picture>

/** Open: the door stands open, the person walks straight in. */
export const OpenDoorPicture = () => <Picture>
  {floor}{person(50, 56)}{link(72, 128, 70)}<path d="M134 108V28h64v80" className="ln" /><path d="M134 28l34 14v66h-34" className="pbody" /><circle cx="160" cy="72" r="2.5" className="icedot" />
</Picture>

/** By approval: the application goes to a sheet that somebody marks. */
export const ApprovalPicture = () => <Picture>
  {floor}{person(46, 56)}{link(68, 94, 70)}
  <rect x="96" y="34" width="62" height="74" rx="5" className="pbody" /><line x1="106" y1="48" x2="148" y2="48" className="ln2" /><line x1="106" y1="60" x2="148" y2="60" className="hair" /><line x1="106" y1="70" x2="134" y2="70" className="hair" />
  <circle cx="142" cy="90" r="11" className="lit" /><path d="M136 90l4 4 8-8" className="ln2" />{person(192, 56)}
</Picture>

/** Closed: the door is shut with a lock, the person stays outside. */
export const ShutDoorPicture = () => <Picture>
  {floor}{person(50, 56)}<path d="M134 108V28h64v80" className="ln" /><rect x="142" y="36" width="48" height="72" rx="3" className="pbody" />
  <rect x="156" y="68" width="20" height="16" rx="3" className="lit" /><rect x="156" y="68" width="20" height="16" rx="3" className="ln" /><path d="M160 68v-5a6 6 0 0 1 12 0v5" className="ln2" />
</Picture>

// The board views of «Порядок і вигляд»: the participant page in small (360 × 196). `levels` are the difficulty words,
// drawn while the difficulty is shown.
export type BoardLevels = { easy: string; medium: string; hard: string; expert: string }
type Level = keyof BoardLevels

const Board = ({ children }: { children: ReactNode }) => <svg className="format-pic format-pic--board" viewBox="0 0 360 196" aria-hidden="true" focusable="false">{children}</svg>
const box = (x: number, y: number, w: number, h: number, kind: string, rx = 4) => <rect x={x} y={y} width={w} height={h} rx={rx} className={kind} />
const stroke = (x: number, y: number, length: number, kind: string) => <path d={`M${x} ${y}h${length}`} className={kind} />
const progress = (x: number, y: number, width: number, part: number) => <>{stroke(x, y, width, "track")}{part > 0 && stroke(x, y, width * part, "done")}</>
const word = (x: number, y: number, text: string, kind = "word") => <text x={x} y={y} className={kind}>{text}</text>
/** A word on its small plate: a difficulty or a tag. */
const chip = (x: number, y: number, text: string) => <>{box(x, y, text.length * 4.6 + 10, 12, "chip", 3)}{word(x + 5, y + 9, text)}</>
/** Example tags of three modules, drawn while the tags are shown. */
export type BoardTags = [string, string, string]

export const BoardListPicture = ({ levels, tags }: { levels?: BoardLevels; tags?: BoardTags }) => <Board>
  {box(6, 4, 348, 42, "box", 6)}{box(297, 5, 56, 40, "artbg", 5)}
  <rect x="307" y="14" width="34" height="23" rx="3" className="ln" /><path d="M307 20h34M312 26h16M312 31h10" className="ln" /><circle cx="338" cy="33" r="5" className="ln2" /><path d="M342 37l4 4" className="ln2" />
  {stroke(16, 17, 58, "strong")}{tags ? chip(16, 23, tags[0]) : stroke(16, 29, 76, "soft")}{progress(16, 39, 262, .4)}
  {box(6, 54, 348, 138, "box", 6)}<path d="M122 54v138" className="hair" />
  {([["ok", 46], ["ok", 58], ["on", 50], ["", 40], ["", 54]] as const).map(([state, length], row) => {
    const y = 66 + row * 25
    return <g key={row}>
      {state === "on" && box(10, y - 9, 108, 20, "pick", 3)}
      <path d={`M14 ${y - 6}v13`} className={state === "ok" ? "barok" : state === "on" ? "barink" : "bar"} />
      {stroke(22, y, length, state === "on" ? "strong" : "line")}{box(92, y - 6, 22, 12, "chip", 6)}
    </g>
  })}
  {stroke(136, 72, 96, "title")}
  {levels && chip(136, 82, levels.easy)}
  {stroke(136, 108, 190, "line")}{stroke(136, 120, 150, "soft")}
  {box(136, 134, 206, 20, "field")}{word(144, 147, "ICE{…}", "mono")}
  {box(136, 162, 64, 18, "button")}{stroke(148, 171, 40, "onbutton")}{stroke(292, 171, 44, "line")}
</Board>

function tile(x: number, y: number, w: number, h: number, name: number, level: Level, solved: boolean, levels?: BoardLevels) {
  return <g key={`${x}-${y}`}>
    {box(x, y, w, h, solved ? "solved" : "box", 5)}{stroke(x + 8, y + 12, name, "line")}{box(x + 8, y + h - 15, 22, 10, "chip", 5)}
    {levels && word(x + 34, y + h - 7, levels[level])}
    {solved && <path d={`M${x + w - 15} ${y + 11}l3 3 6-6`} className="tick" />}
  </g>
}

const heading = (x: number, y: number, w: number, name: number, part: number, tag?: string) => <>{stroke(x, y, name, "strong")}{tag && chip(x + name + 8, y - 8, tag)}{progress(x, y + 10, w, part)}</>

export const BoardRowsPicture = ({ levels, tags }: { levels?: BoardLevels; tags?: BoardTags }) => <Board>
  {heading(6, 12, 348, 70, .4, tags?.[0])}
  {(["easy", "easy", "medium", "hard"] as const).map((level, i) => tile(6 + i * 88, 32, 84, 52, [46, 54, 40, 50][i], level, i < 2, levels))}
  {heading(6, 108, 348, 62, .25, tags?.[1])}
  {(["easy", "medium", "medium", "expert"] as const).map((level, i) => tile(6 + i * 88, 128, 84, 52, [52, 38, 58, 44][i], level, i < 1, levels))}
</Board>

export const BoardColumnsPicture = ({ levels, tags }: { levels?: BoardLevels; tags?: BoardTags }) => <Board>
  {[0, 1, 2].map((column) => {
    const x = 6 + column * 119
    return <g key={column}>
      {heading(x, 12, 110, [44, 48, 36][column], [.4, .22, 0][column])}{tags && chip(x, 25, tags[column])}
      {(["easy", "medium", "hard"] as const).slice(0, column === 2 ? 2 : 3).map((level, i) => tile(x, 42 + i * 49, 110, 44, [50, 62, 44][(i + column) % 3], level, column === 0 && i < 2, levels))}
    </g>
  })}
</Board>

// «Оцінювання»: one, two and three solutions under the line, what a task is worth above it.
const solver = (x: number, y: number) => <g key={x}><circle cx={x} cy={y} r="3.5" className="pbody" /><path d={`M${x - 6} ${y + 12}v-1a6 6 0 0 1 12 0v1`} className="ln" /></g>
const solved = <><line x1="24" y1="78" x2="296" y2="78" className="axis" />{[70, 152.5, 167.5, 235, 250, 265].map((x) => solver(x, 90))}</>
const value = (x: number, y: number, text: string, kind = "val") => <text x={x} y={y} textAnchor="middle" className={kind}>{text}</text>
const Scoring = ({ children, small }: { children: ReactNode; small?: boolean }) => <svg className={`format-pic format-pic--scoring${small ? " format-pic--hint" : ""}`} viewBox="0 0 320 112" aria-hidden="true" focusable="false">{children}</svg>

export const FixedPointsPicture = () => <Scoring>
  {solved}<path d="M40 40H280" className="ln2" />
  {[70, 160, 250].map((x) => <g key={x}><circle cx={x} cy="40" r="3.5" className="icedot" />{value(x, 28, "300")}</g>)}
</Scoring>

// How the points of a task go down: by the number of solves, by the place of a solve, or with time.
const bySolves = <>
  {solved}<path d="M40 22C90 22 110 44 160 50S230 63 280 65" className="ln2" />
  {([[70, 27, "300"], [160, 50, "220"], [250, 63, "160"]] as const).map(([x, y, text]) => <g key={x}><circle cx={x} cy={y} r="3.5" className="icedot" />{value(x + 14, y - 7, text)}</g>)}
</>
const byOrder = <>
  <line x1="40" y1="100" x2="280" y2="100" className="axis" />
  {([[64, 30, "1", "300"], [128, 52, "2", "220"], [192, 68, "3", "160"]] as const).map(([x, y, place, text]) => <g key={place}>
    <rect x={x} y={y} width="64" height={100 - y} rx="3" className="pbody" />{value(x + 32, y + 20, place, "val val--ice")}{value(x + 32, y - 7, text)}
  </g>)}
</>
const byTime = <>
  <line x1="40" y1="94" x2="262" y2="94" className="ln" /><path d="m256 90 6 4-6 4" className="ln" />
  <path d="M48 28C112 28 132 78 240 78" className="ln2" /><circle cx="48" cy="28" r="3.5" className="icedot" /><circle cx="240" cy="78" r="3.5" className="icedot" />
  {value(64, 20, "300")}{value(240, 68, "60")}
  <circle cx="286" cy="94" r="13" className="pbody" /><path d="M286 86v8l6 4" className="ln2" />
</>

export const DynamicPointsPicture = ({ way = 1 }: { way?: 1 | 2 | 3 }) => <Scoring>
  <g key={way} className="pic-fade">{way === 2 ? byOrder : way === 3 ? byTime : bySolves}</g>
</Scoring>

// A paid hint: what was, the hint, what is left.
const hintMove = (before: string, after: string, mark: ReactNode) => <Scoring small>
  <rect x="6" y="10" width="76" height="44" rx="6" className="pbody" />{value(44, 37, before)}
  <circle cx="116" cy="28" r="7" className="lit" /><circle cx="116" cy="28" r="7" className="ln2" /><path d="M113 39h6M132 32H158m-5-4 5 4-5 4" className="ln2" />
  <rect x="168" y="10" width="76" height="44" rx="6" className="pbody" />{value(206, 37, after, "val val--ice")}{mark}
</Scoring>

/** The task pays less when it is solved. */
export const HintRewardPicture = () => hintMove("300", "270", <path d="M258 32l6 6 12-12" className="ln2" />)
/** The score drops at once. */
export const HintBalancePicture = () => hintMove("800", "770", <path d="M258 24v16m-5-5 5 5 5-5" className="ln2" />)
