"use client"

import { useEffect, useId, useRef, type ReactNode } from "react"
import { X } from "lucide-react"
import { useT } from "@host/i18n/useT"

// The details of one row (page standard 16.5), the same on every site: a block at the right of the table, inside
// the content, as high as the table, with its own frame. On a phone it takes the whole width instead of the table.

/** The table and, beside it, the details of the chosen row (nothing chosen: the table alone). */
export function DetailsSplit({ details, className, children }: { details: ReactNode; className?: string; children: ReactNode }) {
  return <div className={`ib-split${details ? " has-details" : ""}${className ? ` ${className}` : ""}`}>
    <div className="ib-split__list">{children}</div>
    {details}
  </div>
}

/** The block itself: a title, one line under it, a close button; long content scrolls inside. Esc closes it, and
    the focus goes back to where it came from. */
export function Details({ title, meta, lead, state, menu, onClose, actions, children }: {
  title: ReactNode; meta?: ReactNode; onClose: () => void; actions?: ReactNode; children: ReactNode
  /** The picture of what the block is about, left of the title. */
  lead?: ReactNode
  /** What is not as usual, under the title. */
  state?: ReactNode
  /** The rest of what can be done with it, beside the close button. */
  menu?: ReactNode
}) {
  const t = useT()
  const id = useId()
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null
    close.current?.focus({ preventScroll: true })
    return () => { if (from?.isConnected) from.focus({ preventScroll: true }) }
  }, [])
  return <aside className="ib-details" aria-labelledby={id} onKeyDown={(event) => {
    // A window opened from the block answers its own Esc.
    if (event.key === "Escape" && !event.defaultPrevented && !(event.target as HTMLElement).closest("dialog")) { event.preventDefault(); onClose() }
  }}>
    <div className="ib-details__box">
      <header className="ib-details__head">
        {lead}
        <div><h2 id={id}>{title}</h2>{meta && <p>{meta}</p>}{state}</div>
        {menu}
        <button ref={close} type="button" className="ib-icon-btn ib-icon-btn--sm" aria-label={t("ui.details.close")} onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </header>
      <div className="ib-details__body">{children}</div>
      {actions && <footer className="ib-details__actions">{actions}</footer>}
    </div>
  </aside>
}
