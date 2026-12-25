"use client"

import { useEffect, useState } from "react"
import { useLang } from "@/i18n/useT"
import { BUILD_LANG, type Lang } from "@/lib/language"

/**
 * Guide text in the language shown. The page is rendered with the text of this build; after a switch in place the text
 * of the other language is loaded, and the one on screen stays until it arrives (or if it cannot be loaded).
 */
export function useGuideText<T>(built: T, load: (lang: Lang) => Promise<T>, key: string): { value: T; lang: Lang } {
  const lang = useLang()
  const wanted = `${lang}/${key}`
  const [other, setOther] = useState<{ wanted: string; value: T; lang: Lang } | null>(null)

  useEffect(() => {
    if (lang === BUILD_LANG) return
    let active = true
    load(lang)
      .then((value) => { if (active) setOther({ wanted, value, lang }) })
      .catch(() => {})
    return () => { active = false }
    // load is made anew on every render; lang and key say what it loads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted])

  return lang !== BUILD_LANG && other?.wanted === wanted ? other : { value: built, lang: BUILD_LANG }
}
