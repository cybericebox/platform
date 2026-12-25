"use client"

// The parts of the document a switch of language must reach that no component renders: the tab title (the router writes
// it in the language of the build on every navigation) and the description.
import { useEffect } from "react"
import { retitle } from "@/i18n/t"
import { useLang, useT } from "@/i18n/useT"

export function DocumentLanguage() {
  const lang = useLang()
  const t = useT()
  useEffect(() => {
    const apply = () => {
      const title = retitle(document.title)
      if (title !== document.title) document.title = title
    }
    apply()
    document.querySelector('meta[name="description"]')?.setAttribute("content", t("meta.description"))
    const observer = new MutationObserver(apply)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [lang, t])
  return null
}
