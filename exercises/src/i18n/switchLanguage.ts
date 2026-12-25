import { getLang, pageIn, rememberLanguage, setLang, type Lang } from "@/lib/language"
import { loadCatalog } from "./catalogs"

// The last choice wins when two follow each other faster than a download.
let wanted: Lang | undefined

/**
 * Remember the choice and show this page in it, without loading it again: the address, the form fields, the open dialogs
 * and the loaded data all stay; only the texts change.
 */
export async function switchLanguage(lang: Lang): Promise<void> {
  wanted = lang
  rememberLanguage(lang)
  try {
    await loadCatalog(lang)
  } catch {
    // The chunk is gone (the site was updated meanwhile): the page of that language is the way there.
    const target = pageIn(lang, window.location)
    // the address comes from the current one: only this site is ever opened
    const { origin } = window.location
    window.location.assign(new URL(target, origin).origin === origin ? target : "/")
    return
  }
  if (wanted !== lang || lang === getLang()) return
  document.documentElement.lang = lang
  setLang(lang)
}