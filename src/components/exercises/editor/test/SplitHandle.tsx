"use client"

import { useState, type RefObject } from "react"

export const SHARE_MIN = 25
export const SHARE_MAX = 65

const within = (share: number) => Math.min(SHARE_MAX, Math.max(SHARE_MIN, share))

/** The line between the task and the windows: dragged with the pointer, moved with the arrow keys. */
export function SplitHandle({ share, onShare, container, label }: { share: number; onShare: (share: number) => void; container: RefObject<HTMLDivElement | null>; label: string }) {
  const [dragging, setDragging] = useState(false)
  const to = (x: number) => {
    const box = container.current?.getBoundingClientRect()
    if (box && box.width > 0) onShare(within(Math.round(((x - box.left) / box.width) * 100)))
  }
  return <div role="separator" tabIndex={0} aria-orientation="vertical" aria-label={label} aria-valuenow={share} aria-valuemin={SHARE_MIN} aria-valuemax={SHARE_MAX}
    className="group relative w-px shrink-0 cursor-col-resize touch-none bg-border focus-visible:outline-2 focus-visible:outline-primary"
    onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); setDragging(true) }}
    onPointerMove={(event) => { if (dragging) to(event.clientX) }}
    onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)}
    onKeyDown={(event) => {
      const step = event.key === "ArrowLeft" ? -5 : event.key === "ArrowRight" ? 5 : 0
      if (step === 0) return
      event.preventDefault()
      onShare(within(share + step))
    }}>
    <span aria-hidden="true" className="absolute inset-y-0 -left-1.5 z-10 w-3 group-hover:bg-[var(--ib-hover)]" />
    {/* While it is dragged a clear sheet covers the frames, which would take the pointer. */}
    {dragging && <span aria-hidden="true" className="fixed inset-0 z-30 cursor-col-resize" />}
  </div>
}
