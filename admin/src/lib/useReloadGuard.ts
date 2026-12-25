"use client"

/**
 * useReloadGuard — asks before a reload or a close would lose something. Identical in the catalog and the admin panel.
 *
 * A browser shows only its own prompt for its reload button and for closing a tab (beforeunload). Cmd+R, Ctrl+R and F5 are
 * keys of the page: they are held back and the caller shows its own dialog (`asking`, `cancel`, `confirm`). Shift+reload
 * and every other key are left alone. When nothing would be lost, neither prompt appears.
 */
import { useCallback, useEffect, useRef, useState } from "react"

// Set while a confirmed reload or link leaves the page: the browser's prompt does not ask a second time.
let unloading = false

export function allowUnload(): void {
  unloading = true
  setTimeout(() => { unloading = false }, 2000)
}

export function isReloadKey(event: KeyboardEvent): boolean {
  if (event.shiftKey || event.altKey) return false
  if (event.key === "F5") return !event.ctrlKey && !event.metaKey
  if (event.metaKey === event.ctrlKey) return false
  const key = event.key.toLowerCase()
  // A layout without Latin letters (Ukrainian): the physical key is what the browser takes.
  return key === "r" || (!/^[a-z]$/.test(key) && event.code === "KeyR")
}

export type ReloadGuardOptions = {
  /** Read at the moment of the reload: would it lose something? */
  loses: () => boolean
  /** Finishes what is on its way to being kept; `loses` is asked again after it. */
  settle?: () => Promise<void>
}

export function useReloadGuard(options: ReloadGuardOptions) {
  const [asking, setAsking] = useState(false)
  const optionsRef = useRef(options)
  useEffect(() => { optionsRef.current = options })

  const reload = useCallback(() => {
    allowUnload()
    window.location.reload()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || unloading || !isReloadKey(event) || !optionsRef.current.loses()) return
      event.preventDefault()
      const { settle } = optionsRef.current
      if (!settle) { setAsking(true); return }
      void settle().then(() => { if (optionsRef.current.loses()) setAsking(true); else reload() })
    }
    const onUnload = (event: BeforeUnloadEvent) => {
      if (unloading || !optionsRef.current.loses()) return
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("beforeunload", onUnload)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("beforeunload", onUnload)
    }
  }, [reload])

  const cancel = useCallback(() => setAsking(false), [])
  const confirm = useCallback(() => { setAsking(false); reload() }, [reload])
  return { asking, cancel, confirm }
}
