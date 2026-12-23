"use client"

import { useCallback, useState, useSyncExternalStore } from "react"
import { BUILD_LANG, getLang, subscribeLang, type Lang } from "@/lib/language"
import { t } from "./t"

/** The active language; the component renders again when it changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribeLang, getLang, () => BUILD_LANG)
}

// One function per language, so anything memoised on t is made again after a switch.
const translators: Record<Lang, typeof t> = {
  uk: (key, vars) => t(key, vars),
  en: (key, vars) => t(key, vars),
}

/** t() for components. */
export function useT(): typeof t {
  return translators[useLang()]
}

/** State for a message on screen: it keeps how to build the text, so the text follows the language. */
export function useTextState(initial?: () => (() => string) | null) {
  const [state, setState] = useState<{ make: () => string } | null>(() => {
    const make = initial?.()
    return make ? { make } : null
  })
  useLang()
  const set = useCallback((make: (() => string) | null) => setState(make ? { make } : null), [])
  return [state ? state.make() : null, set] as const
}
