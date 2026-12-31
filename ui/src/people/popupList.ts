"use client"

import { useCallback, useRef, useState, type KeyboardEvent } from "react"
import { keepOwnScroll } from "../controls/keep-own-scroll"

const rows = (list: HTMLElement | null) => list ? Array.from(list.querySelectorAll<HTMLElement>("button:not([disabled])")) : []

/**
 * The list under a search field. It is drawn outside the field (a dialog that scrolls would clip it and grow a scroll
 * bar; inside a native <dialog> it goes into that dialog), so the keyboard is led into it and back by hand: Tab and
 * ↓ go from the field to the list, ↑ and Shift+Tab come back, Tab past the last row goes on from the field.
 */
export function usePopupList() {
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const boxRef = useCallback((node: HTMLDivElement | null) => {
    box.current = node
    if (node) setContainer(node.closest("dialog"))
  }, [])
  const field = () => box.current?.querySelector("input")
  const inside = (node: Node | null) => Boolean(node && (box.current?.contains(node) || list.current?.contains(node)))

  function fromField(event: KeyboardEvent) {
    const first = rows(list.current)[0]
    if (!first || !(event.key === "ArrowDown" || (event.key === "Tab" && !event.shiftKey))) return
    event.preventDefault()
    first.focus()
  }
  function inList(event: KeyboardEvent) {
    const all = rows(list.current)
    const at = all.indexOf(event.target as HTMLElement)
    if (at < 0) return
    const to = event.key === "ArrowDown" ? all[at + 1] : event.key === "ArrowUp" ? all[at - 1] ?? field() : undefined
    if (to) { event.preventDefault(); to.focus() }
    else if (event.key === "Tab" && event.shiftKey && at === 0) { event.preventDefault(); field()?.focus() }
    // The browser then moves on from the field.
    else if (event.key === "Tab" && !event.shiftKey && at === all.length - 1) field()?.focus()
  }

  return { box, boxRef, container: container ?? undefined, inside, fromField, list: { ref: list, onKeyDown: inList, ...keepOwnScroll({}) } }
}
