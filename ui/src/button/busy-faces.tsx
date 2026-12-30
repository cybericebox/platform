import type { ReactNode } from "react"

// The two faces of a button that can be busy (AGENTS.md «Busy buttons show the operation»): its own content and, while
// busy, the crest or the event logo with the operation in the present tense. Both share one grid cell, so the button
// keeps the width of the wider one and never jumps; the hidden face stays out of the accessible name.
export function BusyFaces({ busy, label, mark, children }: { busy: boolean; label: string; mark: ReactNode; children: ReactNode }) {
  return <span className="ib-btn__faces">
    <span className="ib-btn__face" aria-hidden={busy || undefined}>{children}</span>
    <span className="ib-btn__face ib-btn__face--busy" aria-hidden={!busy || undefined}>{mark}{label}</span>
  </span>
}
