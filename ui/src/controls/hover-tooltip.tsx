"use client"

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { tipCopy } from "./tip-copy"
import { cn } from "@host/utils/cn"

type Position = { left: number; top: number; below: boolean; /** Beside the trigger, when the bubble asked for a side and one has room. */ beside?: "right" | "left"; /** `left` is the bubble's own left edge, not its middle. */ start?: boolean }

const GAP = 7
const MARGIN = 8
// DS tooltip contract (components/tooltip/tooltip.css): hover opens after 300 ms, the bubble is hoverable, Esc dismisses.
const HOVER_DELAY = 300
const LEAVE_DELAY = 120
// A control that does its own thing at a tap (an enabled button, a link, a field): its tap is not for the bubble.
const ACTIONABLE = 'a[href],button:not(:disabled):not([aria-disabled="true"]),input,select,textarea,summary,label,[role="button"]:not([aria-disabled="true"]),[role="menuitem"]:not([data-disabled]):not([aria-disabled="true"])'

// The page's own box for bubbles. Not <body> itself: on the page that replaces the whole document React owns <body>,
// and a portal straight into it never settles.
function hostFor(trigger: Element | null): Element {
  const dialog = trigger?.closest("dialog,[role=dialog],[role=alertdialog]")
  if (dialog) return dialog
  const existing = document.body.querySelector(":scope > [data-tooltips]")
  if (existing) return existing
  const layer = document.createElement("div")
  layer.setAttribute("data-tooltips", "")
  return document.body.appendChild(layer)
}

// Where the pointer was last seen. Content that appears under a pointer at rest (a list that has just opened) gets the
// same "pointer entered" events as a real hover, but at the very same place: that is not a hover, so no bubble.
let rest: { x: number; y: number } | null = null
// Whether the last pointer event was at a new place: a press or a redraw in place is no movement.
let moved = false
if (typeof document !== "undefined") {
  const remember = (event: PointerEvent) => {
    moved = !event.clientX && !event.clientY || !rest || event.clientX !== rest.x || event.clientY !== rest.y
    rest = { x: event.clientX, y: event.clientY }
  }
  document.addEventListener("pointermove", remember, true)
  document.addEventListener("pointerdown", remember, true)
}
// An event without a place (0, 0: a synthetic one) says nothing about rest.
const atRest = (event: { clientX?: number; clientY?: number }) => !!rest && !!(event.clientX || event.clientY) && event.clientX === rest.x && event.clientY === rest.y

type Props = {
  text: string
  // The id of the bubble, for a caller that points at it itself.
  id?: string
  content?: ReactNode
  children: ReactElement
  className?: string
  side?: "top" | "right" | "bottom"
  // Rich content that must wrap whatever the length of the text.
  wrap?: boolean
  // Links the bubble to the child through aria-describedby (the text never goes into the accessible name).
  // "always" is the same, said where a disabled control carries its reason.
  describe?: boolean | "always"
  // Opens only while the child's text is actually cut off by an ellipsis.
  truncated?: boolean
  // Field help: a tap, click, Enter or Space toggles the bubble (touch never opens it by hover) and focus alone does not open it.
  help?: boolean
  // A field help that opens on focus too.
  focusHelp?: boolean
  // Allows a touch tap / click to pin an otherwise hover-and-focus tooltip.
  tap?: boolean
  // Delegate to DOM-owned children (contentEditable pills) without rewriting serialized HTML.
  delegate?: string
  // The delegated children do their own thing at a press and at Enter: the bubble only names them, never takes them.
  controls?: boolean
  textForTarget?: (target: HTMLElement) => string
  // Keeps the bubble away (the header bell while its window is open).
  off?: boolean
  // The bubble starts at the left edge of this part of the child (a row's text) instead of standing over its middle.
  alignTo?: string
  // Only to be read: the mouse passes through it and it goes at once when the pointer leaves, so a list of rows
  // under it stays reachable.
  passive?: boolean
}

// With describe (field help) the bubble stays in the DOM, hidden, so aria-describedby always points at a real node;
// any other tooltip is mounted only while it is open.
export function HoverTooltip({ text, id: ownID, content, wrap = false, children, className, side = "top", describe = false, truncated = false, help = false, focusHelp = false, tap = false, delegate, controls = false, textForTarget, off = false, alignTo, passive = false }: Props) {
  const generated = useId()
  const id = ownID ?? generated
  const delegated = useRef<HTMLElement | null>(null)
  const [delegatedTarget, setDelegatedTarget] = useState<HTMLElement | null>(null)
  const [delegatedText, setDelegatedText] = useState("")
  if (delegate) text = delegatedText
  // Where the bubble is drawn: the dialog of the trigger (the rest of the page is inert beside a modal one), else the page.
  const [host, setHost] = useState<Element | null>(null)
  const [position, setPosition] = useState<Position | null>(null)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const trigger = useRef<HTMLSpanElement>(null)
  const tooltip = useRef<HTMLDivElement>(null)
  const enterTimer = useRef<number | undefined>(undefined)
  const leaveTimer = useRef<number | undefined>(undefined)
  const pressed = useRef(false)
  const touched = useRef(false)
  // A field help is always described: its text is what the "?" says.
  const described = describe !== false || help
  const long = text.length > 180
  const wraps = wrap || text.length > 60 || text.includes("\n") || /\S{24,}/.test(text)
  const empty = !text && !content && !delegate
  const visible = !off && !empty && !dismissed && (hovered || focused || pinned) && position !== null

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the portal target exists only in the browser
    setHost(hostFor(trigger.current))
    return () => { window.clearTimeout(enterTimer.current); window.clearTimeout(leaveTimer.current) }
  }, [])

  const place = useCallback((): boolean => {
    const rect = (delegated.current ?? trigger.current)?.getBoundingClientRect()
    if (!rect) return false
    const child = delegate ? delegated.current : trigger.current?.firstElementChild
    if (truncated && child && child.scrollWidth <= child.clientWidth) return false
    if (side === "right") {
      setPosition({ left: rect.right + GAP, top: rect.top + rect.height / 2, below: false, beside: "right" })
      return true
    }
    const targetLong = delegate && delegated.current ? (textForTarget?.(delegated.current)?.length ?? 0) > 180 : long
    const halfWidth = Math.min(targetLong ? 220 : 152, window.innerWidth / 2)
    const under = side === "bottom" || rect.top < 56
    // The dialog the trigger is in may have opened since the bubble was mounted.
    setHost(hostFor(trigger.current))
    const from = alignTo ? trigger.current?.querySelector(alignTo)?.getBoundingClientRect() : undefined
    if (from) {
      setPosition({ left: from.left, top: under ? rect.bottom + GAP : rect.top - GAP, below: under, start: true })
      return true
    }
    setPosition({
      left: Math.max(halfWidth, Math.min(window.innerWidth - halfWidth, rect.left + rect.width / 2)),
      top: under ? rect.bottom + GAP : rect.top - GAP,
      below: under,
    })
    return true
  }, [long, side, truncated, delegate, textForTarget, alignTo])

  const hide = useCallback(() => {
    window.clearTimeout(enterTimer.current)
    enterTimer.current = undefined
    window.clearTimeout(leaveTimer.current)
    setHovered(false)
    setFocused(false)
    setPinned(false)
  }, [])

  // Where the pointer rested when the trigger appeared under it.
  const resting = useRef<{ x: number; y: number } | null>(null)
  const enter = (event: { pointerType?: string; clientX?: number; clientY?: number }) => {
    window.clearTimeout(leaveTimer.current)
    // Hover never opens on touch: a tap toggles (help) or does nothing.
    if (event.pointerType === "touch" || hovered) return
    // A passive bubble stands over a list that opens under the pointer: only a move over the row asks for it.
    if (passive) return
    resting.current = atRest(event) ? { x: event.clientX!, y: event.clientY! } : null
    if (resting.current) return
    arm()
  }
  const arm = () => {
    window.clearTimeout(enterTimer.current)
    enterTimer.current = window.setTimeout(() => { enterTimer.current = undefined; if (place()) setHovered(true) }, HOVER_DELAY)
  }
  const move = (event: { pointerType?: string; clientX: number; clientY: number }) => {
    if (passive) {
      if (moved && event.pointerType !== "touch" && !hovered && enterTimer.current === undefined) arm()
      return
    }
    const from = resting.current
    if (from && (event.clientX !== from.x || event.clientY !== from.y)) { resting.current = null; arm() }
  }
  const leave = () => {
    // Esc holds it closed only while the pointer stays.
    setDismissed(false)
    resting.current = null
    window.clearTimeout(enterTimer.current)
    enterTimer.current = undefined
    window.clearTimeout(leaveTimer.current)
    leaveTimer.current = window.setTimeout(() => setHovered(false), passive ? 0 : LEAVE_DELAY)
  }
  const keepOpen = () => window.clearTimeout(leaveTimer.current)

  const focusIn = () => {
    setDismissed(false)
    if (help && !focusHelp) return
    // Focus that comes from a pointer press is not keyboard focus: hover already covers it.
    const keyboard = !pressed.current
    pressed.current = false
    if (keyboard && place()) setFocused(true)
  }

  const toggleOnClick = (target?: EventTarget) => {
    // A phone has no hover: a tap that runs nothing of its own (a disabled control, a cut-off text) opens the bubble.
    const readOnTap = touched.current && target instanceof Element && !target.closest(ACTIONABLE)
    if (!help && !tap && !delegate && !readOnTap) return
    setDismissed(false)
    if (pinned) { setPinned(false); return }
    if (place()) setPinned(true)
  }

  useLayoutEffect(() => {
    // The top layer: above dialogs, sticky headers, menus and scrolled tables, and placed against the window.
    const layer = tooltip.current
    try {
      if (visible) layer?.showPopover()
      else layer?.hidePopover()
    } catch { /* already so, or no popover support */ }
    if (!visible) return
    const anchor = (delegated.current ?? trigger.current)?.getBoundingClientRect()
    const height = tooltip.current?.getBoundingClientRect().height ?? 0
    if (!anchor || !height || !position) return
    if (side === "right") {
      // To the right while there is room, else to the left, else above or below the row: never cut by the window.
      const width = tooltip.current?.getBoundingClientRect().width ?? 0
      const beside = anchor.right + GAP + width <= window.innerWidth - MARGIN ? "right" : anchor.left - GAP - width >= MARGIN ? "left" : null
      if (beside) {
        const left = beside === "right" ? anchor.right + GAP : anchor.left - GAP
        const top = Math.max(MARGIN + height / 2, Math.min(window.innerHeight - MARGIN - height / 2, anchor.top + anchor.height / 2))
        if (beside !== position.beside || Math.abs(left - position.left) > 0.5 || top !== position.top) setPosition({ left, top, below: false, beside })
        return
      }
    }
    const above = anchor.top - MARGIN
    const below = window.innerHeight - anchor.bottom - MARGIN
    const placeBelow = side === "bottom" ? below >= height || below > above : above < height && below > above
    // It never leaves the window sideways either, whatever its width turned out to be.
    const half = (tooltip.current?.getBoundingClientRect().width ?? 0) / 2
    const from = position.start && alignTo ? trigger.current?.querySelector(alignTo)?.getBoundingClientRect() : undefined
    const left = from ? Math.max(MARGIN, Math.min(window.innerWidth - MARGIN - half * 2, from.left))
      : half ? Math.max(MARGIN + half, Math.min(window.innerWidth - MARGIN - half, anchor.left + anchor.width / 2)) : position.left
    if (position.beside || placeBelow !== position.below || Math.abs(left - position.left) > 0.5) {
      setPosition({ left, top: placeBelow ? anchor.bottom + GAP : anchor.top - GAP, below: placeBelow, start: position.start })
    }
  }, [visible, position, side, host, alignTo])

  // The trigger can move under an open bubble (a dialog still animating in): the bubble follows it.
  useEffect(() => {
    if (!visible) return
    const anchor = () => (delegated.current ?? trigger.current)?.getBoundingClientRect()
    let last = anchor()
    let frame = requestAnimationFrame(function follow() {
      const rect = anchor()
      if (rect && last && (Math.abs(rect.left - last.left) > 0.5 || Math.abs(rect.top - last.top) > 0.5)) place()
      last = rect
      frame = requestAnimationFrame(follow)
    })
    return () => cancelAnimationFrame(frame)
  }, [visible, place])

  useEffect(() => {
    const child = delegate ? delegated.current : trigger.current?.firstElementChild
    if (!described || !child) return
    const previous = child.getAttribute("aria-describedby")
    if (previous?.split(" ").includes(id)) return
    child.setAttribute("aria-describedby", previous ? `${previous} ${id}` : id)
    return () => { if (previous) child.setAttribute("aria-describedby", previous); else child.removeAttribute("aria-describedby") }
  }, [described, id, host, delegatedTarget, delegate])

  // Help triggers expose the open state.
  useEffect(() => {
    const child = delegate ? delegated.current : trigger.current?.firstElementChild
    if (!help || !child) return
    child.setAttribute("aria-expanded", pinned ? "true" : "false")
  }, [help, tap, pinned, delegate])

  useEffect(() => {
    if (!visible) return
    const inside = (node: EventTarget | null) => !!(node as Node | null) && ((delegate ? delegated.current : trigger.current)?.contains(node as Node) || tooltip.current?.contains(node as Node))
    const outsideMove = (event: PointerEvent) => { if (!inside(event.target)) setHovered(false) }
    const outsideDown = (event: PointerEvent) => { if (!inside(event.target)) hide() }
    const exitWindow = (event: PointerEvent) => { if (!event.relatedTarget) setHovered(false) }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      const wasPinned = pinned
      // A bubble the person opened here closes alone, not the dialog it sits in; a bubble that only came with the
      // focus leaves Esc to the page (a menu, a drag).
      if (pinned || (hovered && host && !host.hasAttribute("data-tooltips"))) { event.preventDefault(); event.stopPropagation() }
      hide()
      setDismissed(true)
      // A bubble opened by tap or Enter returns focus to its trigger.
      if (wasPinned) (delegated.current ?? trigger.current?.firstElementChild as HTMLElement | null)?.focus()
    }
    document.addEventListener("pointermove", outsideMove, true)
    document.addEventListener("pointerdown", outsideDown, true)
    window.addEventListener("keydown", escape, true)
    window.addEventListener("pointerout", exitWindow, true)
    window.addEventListener("blur", hide)
    document.addEventListener("visibilitychange", hide)
    window.addEventListener("scroll", hide, true)
    window.addEventListener("resize", hide)
    return () => {
      document.removeEventListener("pointermove", outsideMove, true)
      document.removeEventListener("pointerdown", outsideDown, true)
      window.removeEventListener("keydown", escape, true)
      window.removeEventListener("pointerout", exitWindow, true)
      window.removeEventListener("blur", hide)
      document.removeEventListener("visibilitychange", hide)
      window.removeEventListener("scroll", hide, true)
      window.removeEventListener("resize", hide)
    }
  }, [visible, pinned, hovered, host, hide, delegate])

  const selectTarget = (target: EventTarget | null): boolean => {
    if (!delegate) return true
    const element = target instanceof Element ? target.closest<HTMLElement>(delegate) : null
    if (!element || !trigger.current?.contains(element)) return false
    if (delegated.current !== element) {
      hide()
      delegated.current = element
      setDelegatedTarget(element)
      setDelegatedText(textForTarget?.(element) ?? "")
      setDismissed(false)
    }
    return true
  }

  return <>
    <span
      ref={trigger}
      className={cn("inline-flex", className)}
      onPointerEnter={delegate ? undefined : enter}
      onPointerOver={delegate ? (event) => { if (selectTarget(event.target)) enter(event) } : undefined}
      onPointerOut={delegate ? (event) => { if (!delegated.current?.contains(event.relatedTarget as Node | null)) leave() } : undefined}
      // The first real move over a trigger that appeared under the pointer is its hover.
      onPointerMove={delegate ? undefined : move}
      onPointerLeave={leave}
      onMouseEnter={delegate ? undefined : enter}
      onMouseLeave={leave}
      onFocusCapture={(event) => { if (selectTarget(event.target)) focusIn(); else if (delegate) { pressed.current = false; hide() } }}
      onInputCapture={delegate ? hide : undefined}
      onKeyDownCapture={delegate && !controls ? (event) => {
        pressed.current = false
        if (event.target === delegated.current && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault()
          event.stopPropagation()
          toggleOnClick()
        }
      } : undefined}
      onBlurCapture={(event) => { setFocused(false); setDismissed(false); if (delegate && !delegated.current?.contains(event.relatedTarget as Node | null)) hide() }}
      onPointerDownCapture={(event) => { touched.current = event.pointerType === "touch"; pressed.current = !delegate || (event.target instanceof Element && !!event.target.closest(delegate)) }}
      onClick={(event) => { if (controls) { hide(); setDismissed(true) } else if (selectTarget(event.target)) toggleOnClick(event.target) }}
    >{children}</span>
    {host && !empty && (described || visible) && createPortal(
      <div
        ref={tooltip}
        id={id}
        role="tooltip"
        // No popover where the browser has none: the bubble is then a fixed box above the page.
        popover={"showPopover" in HTMLElement.prototype ? "manual" : undefined}
        onPointerEnter={keepOpen}
        onMouseEnter={keepOpen}
        onPointerLeave={leave}
        onMouseLeave={leave}
        className={`ib-tooltip fixed z-[100] [overflow-wrap:anywhere] ${wraps ? "whitespace-pre-line" : "whitespace-nowrap"} rounded-md border border-[var(--ib-tip-line)] bg-[var(--ib-tip-bg)] px-2.5 py-1.5 text-[length:var(--ib-fs-13)] font-medium leading-snug text-[var(--ib-tip-fg)]`}
        style={{
          // A popover brings its own box: placed by left and top alone, as wide as its text.
          inset: "auto", margin: 0, overflow: "visible", width: "max-content",
          left: position?.left ?? 0, top: position?.top ?? 0,
          visibility: visible ? "visible" : "hidden", opacity: visible ? 1 : 0, pointerEvents: visible && !passive ? "auto" : "none",
          maxWidth: long ? "min(27.5rem, calc(100vw - 2rem))" : wraps ? "min(18rem, calc(100vw - 2rem))" : "calc(100vw - 1rem)",
          transform: position?.beside ? `translate(${position.beside === "left" ? "-100%" : "0"}, -50%)` : `translate(${position?.start ? "0" : "-50%"}, ${position?.below ? "0" : "-100%"})`,
        }}
      >{typeof (content ?? text) === "string" ? tipCopy((content ?? text) as string) : content}</div>,
      host,
    )}
  </>
}
