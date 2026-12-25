"use client"

// The parts of the document a switch of language must reach that no component renders: the tab title the router writes
// in the language of the build on every navigation.
import { useEffect } from "react"
import { retitle } from "@/i18n/t"
import { useLang } from "@/i18n/useT"

export function DocumentLanguage() {
  const lang = useLang()
  useEffect(() => {
    const apply = () => {
      const title = retitle(document.title)
      if (title !== document.title) document.title = title
    }
    apply()
    const observer = new MutationObserver(apply)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [lang])
  return null
}
