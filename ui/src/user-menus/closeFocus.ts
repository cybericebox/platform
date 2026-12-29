"use client"

// Part of the shared user menus: the same bytes in every frontend (core.sha256.json). Change it in all five.

import { useCallback, useEffect, useRef } from "react"

/**
 * The onCloseAutoFocus of a header window. Closed with the keyboard, focus goes back to its button (which shows its
 * outline); closed with the mouse or a finger, nothing stays on the button: no ring, no hint.
 */
export function useCloseFocus(): (event: Event) => void {
  const pointerRef = useRef(false)
  useEffect(() => {
    const byPointer = () => { pointerRef.current = true }
    const byKey = () => { pointerRef.current = false }
    document.addEventListener("pointerdown", byPointer, true)
    document.addEventListener("keydown", byKey, true)
    return () => {
      document.removeEventListener("pointerdown", byPointer, true)
      document.removeEventListener("keydown", byKey, true)
    }
  }, [])
  return useCallback((event: Event) => { if (pointerRef.current) event.preventDefault() }, [])
}
