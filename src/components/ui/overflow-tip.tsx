"use client"

// Our bubble instead of the browser's `title` tooltip, for text cut off by an ellipsis: put
// `data-overflow-tip={fullText}` on the element that truncates. Nothing shows while the text fits.
// One listener set for the whole page (mounted once in the root layout), so a list of a thousand rows
// costs nothing until a row is hovered, and the markup keeps its flex / grid / truncate layout.
// Keyboard: it opens when the element itself, or the focusable control around it, takes focus.

import * as React from "react"
import { createPortal } from "react-dom"

const ATTRIBUTE = "data-overflow-tip"
const SELECTOR = `[${ATTRIBUTE}]`
// a focused control may hold the cut text; a focused container (a menu, a dialog) speaks for none of its texts
const CONTROL = "a[href],button,summary,[role=button],[role=menuitem],[role=option],[role=tab],[role=row]"
const EDGE = 8
// the bubble and its contract are those of HoverTooltip (ds-v2): hover opens after 300 ms, the bubble is hoverable, Esc dismisses
const OPEN_DELAY = 300
const CLOSE_DELAY = 100

/** True while an ellipsis (one line or line-clamp) really hides a part of the text. */
export function isCut(element: Element): boolean {
  return element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight + 1
}

type Tip = { text: string; rect: DOMRect }

export function OverflowTipLayer() {
  const [tip, setTip] = React.useState<Tip | null>(null)
  const bubbleRef = React.useRef<HTMLSpanElement>(null)

  React.useEffect(() => {
    // the element under the pointer (waiting to open), and the one whose bubble is open
    let pointed: Element | null = null
    let shown: Element | null = null
    let openTimer: number | undefined
    let closeTimer: number | undefined

    const clear = () => {
      window.clearTimeout(openTimer)
      window.clearTimeout(closeTimer)
      closeTimer = undefined
    }
    const close = () => {
      closeTimer = undefined
      shown = null
      setTip(null)
    }
    const hide = () => {
      clear()
      pointed = null
      close()
    }
    const open = (element: Element) => {
      const text = element.getAttribute(ATTRIBUTE)
      if (!element.isConnected || !text || !isCut(element)) return
      clear()
      shown = element
      setTip({ text, rect: element.getBoundingClientRect() })
    }
    const inBubble = (node: EventTarget | null) => node instanceof Node && !!bubbleRef.current?.contains(node)

    const over = (event: PointerEvent) => {
      // a tap never opens a hover hint
      if (event.pointerType === "touch") return
      const target = event.target instanceof Element ? event.target.closest(SELECTOR) : null
      // on the open bubble, or back on its text before it closed
      if (inBubble(event.target) || (shown && target === shown)) {
        clear()
        pointed = shown
        return
      }
      if (target !== pointed) {
        window.clearTimeout(openTimer)
        pointed = target
        if (target) openTimer = window.setTimeout(open, OPEN_DELAY, target)
      }
      if (shown && closeTimer === undefined) closeTimer = window.setTimeout(close, CLOSE_DELAY)
    }
    const out = (event: PointerEvent) => { if (!event.relatedTarget) hide() }
    const focus = (event: FocusEvent) => {
      const target = event.target
      // only keyboard focus: a click already hovers
      if (!(target instanceof Element) || !target.matches(":focus-visible")) return
      const element = target.closest(SELECTOR) ?? (target.matches(CONTROL) ? Array.from(target.querySelectorAll(SELECTOR)).find(isCut) : undefined)
      hide()
      if (element) open(element)
    }
    const press = (event: PointerEvent) => { if (!inBubble(event.target)) hide() }
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") hide() }

    document.addEventListener("pointerover", over)
    document.addEventListener("pointerout", out)
    document.addEventListener("focusin", focus)
    document.addEventListener("focusout", hide)
    document.addEventListener("pointerdown", press, true)
    document.addEventListener("keydown", key, true)
    window.addEventListener("scroll", hide, true)
    window.addEventListener("resize", hide)
    return () => {
      clear()
      document.removeEventListener("pointerover", over)
      document.removeEventListener("pointerout", out)
      document.removeEventListener("focusin", focus)
      document.removeEventListener("focusout", hide)
      document.removeEventListener("pointerdown", press, true)
      document.removeEventListener("keydown", key, true)
      window.removeEventListener("scroll", hide, true)
      window.removeEventListener("resize", hide)
    }
  }, [])

  // keep the bubble on the screen: shift it sideways, and open it under the text when there is no room above
  React.useLayoutEffect(() => {
    const node = bubbleRef.current
    if (!tip || !node) return
    node.style.marginLeft = "0px"
    Object.assign(node.style, { top: "auto", bottom: "calc(100% + 6px)" })
    const box = node.getBoundingClientRect()
    const width = document.documentElement.clientWidth || window.innerWidth
    const shift = box.left < EDGE ? EDGE - box.left : box.right > width - EDGE ? width - EDGE - box.right : 0
    node.style.marginLeft = `${shift}px`
    if (box.top < EDGE) Object.assign(node.style, { top: "calc(100% + 6px)", bottom: "auto" })
    // a modal dialog closes on a press outside of it: a press on the bubble is not one
    const keep = (event: Event) => event.stopPropagation()
    node.addEventListener("pointerdown", keep)
    return () => node.removeEventListener("pointerdown", keep)
  }, [tip])

  if (!tip) return null
  const { left, top, width, height } = tip.rect
  // an invisible box over the cut text places the bubble
  return createPortal(
    <span data-overflow-bubble="" aria-hidden="true" style={{ position: "fixed", left, top, width, height, display: "block", pointerEvents: "none", zIndex: "var(--ib-z-tooltip)" }}>
      <span ref={bubbleRef} role="tooltip" className="ib-tip__bubble pointer-events-auto absolute left-1/2 w-max max-w-[min(280px,calc(100vw-32px))] -translate-x-1/2 rounded-md border border-[var(--ib-tip-line)] bg-[var(--ib-tip-bg)] px-2.5 py-1.5 text-left text-[length:var(--ib-fs-13)] font-medium leading-snug text-[var(--ib-tip-fg)]" style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>{tip.text}</span>
    </span>,
    document.body,
  )
}
