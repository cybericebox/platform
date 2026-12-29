"use client"

import { useEffect, useRef, useState } from "react"
import { Eye, EyeOff } from "lucide-react"
import { useT } from "@host/i18n/useT"

/** A sent answer: hidden until its eye is pressed, hidden again when the page or the panel is left. The value may
    come only after the press (onShow asks for it); a failed read is said under it. With `hideAfter` it also hides itself
    that many seconds after it was opened, and a ring round the eye runs out meanwhile; onHide tells the owner to forget
    the value. */
export function HiddenAnswer({ value, label, onShow, onHide, hideAfter, error }: {
  value?: string
  /** What the eye does, for a reader of the screen; by default «show / hide the answer». */
  label?: string
  onShow?: () => void
  /** Hidden again, by the eye or by time. */
  onHide?: () => void
  hideAfter?: number
  error?: string
}) {
  const t = useT()
  const [shown, setShown] = useState(false)
  const hide = () => { setShown(false); onHide?.() }
  // The owner passes a new function each render: the clock must not start over with it.
  const latestHide = useRef(hide)
  useEffect(() => { latestHide.current = hide })
  useEffect(() => {
    if (!shown || !hideAfter) return
    const timer = setTimeout(() => latestHide.current(), hideAfter * 1000)
    return () => clearTimeout(timer)
  }, [shown, hideAfter])
  const name = label ?? t(shown ? "ui.answer.hide" : "ui.answer.show")
  return <span className="ib-answer">
    <button type="button" className="ib-icon-btn ib-icon-btn--sm" aria-label={name} aria-pressed={shown} onClick={() => { if (shown) hide(); else { onShow?.(); setShown(true) } }}>
      {shown ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
      {shown && !!hideAfter && <svg className="ib-answer__timer" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" pathLength="100" style={{ animationDuration: `${hideAfter}s` }} /></svg>}
    </button>
    {shown && value !== undefined ? <code>{value}</code> : <span className="ib-answer__mask" aria-hidden="true">••••••••</span>}
    {shown && error && <span className="ib-field__error" role="alert">{error}</span>}
  </span>
}
