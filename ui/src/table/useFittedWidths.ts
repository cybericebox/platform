"use client"

import { useEffect, useState, type RefObject } from "react"
import { FIT_COL_WIDTH, FIT_IDENTITY_WIDTH, fitWidths } from "./columns"

/**
 * The drawn widths of a table's columns, narrowed so they fit the table's own box. `fixed` is what the other columns
 * take (selection, row actions); a width the person dragged is left alone.
 */
export function useFittedWidths(box: RefObject<HTMLElement | null>, keys: readonly string[], { widthOf, floorOf, identity, fixed, saved }: {
  widthOf: (key: string) => number
  floorOf?: (key: string) => number | undefined
  identity: string
  fixed: number
  saved?: Record<string, number>
}): (key: string) => number {
  const [room, setRoom] = useState(0)
  useEffect(() => {
    const element = box.current
    if (!element || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => setRoom(Math.floor(entry.contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [box])
  const fitted = fitWidths(keys.map((key) => {
    const width = widthOf(key)
    return { width, floor: saved?.[key] ? width : Math.min(width, floorOf?.(key) ?? (key === identity ? FIT_IDENTITY_WIDTH : FIT_COL_WIDTH)) }
  }), room - fixed)
  const byKey = new Map(keys.map((key, index) => [key, fitted[index]]))
  return (key) => byKey.get(key) ?? widthOf(key)
}
