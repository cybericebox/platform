"use client"

import { useEffect, useLayoutEffect, useState, type RefObject } from "react"

/**
 * How many columns a content-sized table has to give up to stay inside its box: one more while it is still wider.
 * `order` is the least important first. Nothing is given up where the rows are cards. A change of the width or of the
 * rows starts over.
 */
export function useAutoDrop(box: RefObject<HTMLElement | null>, table: RefObject<HTMLTableElement | null>, order: readonly string[], rows: unknown): ReadonlySet<string> {
  const [room, setRoom] = useState(0)
  useEffect(() => {
    const element = box.current
    if (!element || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => setRoom(Math.floor(entry.contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [box])
  const key = `${room}|${order.join(",")}`
  const [state, setState] = useState<{ key: string; rows: unknown; count: number }>({ key: "", rows: null, count: 0 })
  const count = state.key === key && state.rows === rows ? state.count : 0
  // Before the paint: each step draws the table without one more column and looks again.
  useLayoutEffect(() => {
    const element = box.current, drawn = table.current
    if (!element || !drawn || count >= order.length || getComputedStyle(drawn).display !== "table") return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the width of the drawn table is known only after it is drawn
    if (drawn.offsetWidth > element.clientWidth + 1) setState({ key, rows, count: count + 1 })
  })
  return new Set(order.slice(0, count))
}
