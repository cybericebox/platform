"use client"

import {use, useSyncExternalStore} from "react"
import {getLang, subscribeLang, type Lang} from "@/utils/language"
import {LanguageContext} from "./LanguageProvider"
import {t} from "./t"

/** The language shown; the component renders again when it changes. */
export function useLang(): Lang {
    // on the server and while the page is made interactive: the language of the request
    const served = use(LanguageContext)
    return useSyncExternalStore(subscribeLang, getLang, () => served)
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
