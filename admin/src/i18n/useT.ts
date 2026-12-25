"use client"

import { useSyncExternalStore } from "react"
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
