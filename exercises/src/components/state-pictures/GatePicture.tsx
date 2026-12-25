"use client"

// Before the start: the closed gates. A file of its own with its own styles, so a site that does not show them does not
// load them.

import { Ly, Picture } from "./StatePicture"
import "./gate-picture.css"

const VIEW = "0 0 360 70"

function Leaf({ x }: { x: number }) {
  return (
    <>
      <rect x={x} y={8} width={50} height={52} rx={3} className="gate" />
      {[10, 20, 30, 40].map((dx) => <line key={dx} x1={x + dx} y1={8} x2={x + dx} y2={60} className="hair" />)}
    </>
  )
}

/** `still`: something on the page is counting seconds, so the gates rest. */
export function GatePicture({ still = false, className }: { still?: boolean; className?: string }) {
  return (
    <Picture name="gate" className={[still && "is-still", className].filter(Boolean).join(" ")}>
      <Ly vb={VIEW} className="inside"><path d="M173 50V20h14l-4 5 4 5h-14" className="ln2" /></Ly>
      <Ly vb={VIEW} className="leaf-left"><Leaf x={130} /></Ly>
      <Ly vb={VIEW} className="leaf-right"><Leaf x={180} /></Ly>
      <Ly vb={VIEW}><line x1={112} y1={60} x2={248} y2={60} className="ln" /></Ly>
    </Picture>
  )
}
