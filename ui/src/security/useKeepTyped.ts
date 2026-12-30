"use client"

import { useEffect, useState, type ChangeEvent, type RefObject } from "react"

// What was typed (or filled in by a password manager) before the page was ready stays. Taking the page over, React
// empties a controlled field, so its text is read while the field is first rendered (the server HTML still holds it,
// under the same id) and handed to the form right after.
export function useKeepTyped(ref: RefObject<HTMLInputElement | null>, id: string | undefined, onChange?: (event: ChangeEvent<HTMLInputElement>) => void): void {
  const [typed] = useState(() => {
    const field = typeof document === "undefined" || !id ? null : document.getElementById(id)
    return field ? (field as HTMLInputElement).value ?? "" : ""
  })
  useEffect(() => {
    if (!typed) return
    // After the form has begun to listen (its own effects run after its fields').
    const later = window.setTimeout(() => {
      const input = ref.current
      if (!input || !onChange) return
      input.value = typed
      onChange({ target: input, currentTarget: input } as ChangeEvent<HTMLInputElement>)
    })
    return () => window.clearTimeout(later)
    // Once, on the first take-over of the field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
