"use client"

// The language of the page. The server passes the one of the request; the browser starts with it (loading its catalog
// before the page is made interactive) and keeps it from then on, changed only by i18n/switchLanguage.
import {createContext, use, useState, type ReactNode} from "react"
import {getLang, setLang, setServerLang, type Lang} from "@/utils/language"
import {hasCatalog, loadCatalog} from "./catalogs"

export const LanguageContext = createContext<Lang>("uk")

if (typeof window === "undefined") {
    // Server render only: t() is called by components and their helpers during the render of one request.
    setServerLang(() => {
        try {
            // eslint-disable-next-line react-hooks/rules-of-hooks, @eslint-react/rules-of-hooks -- use() reads a context from any function called while rendering, and throws outside one
            return use(LanguageContext)
        } catch {
            return undefined
        }
    })
}

export function LanguageProvider({lang, children}: {lang: Lang; children: ReactNode}) {
    // Before the children render, once: later renders (a refresh of the server part) do not undo a switch.
    useState(() => {if (typeof window !== "undefined") setLang(lang)})
    const shown = typeof window === "undefined" ? lang : getLang()
    if (!hasCatalog(shown)) use(loadCatalog(shown))
    return <LanguageContext value={lang}>{children}</LanguageContext>
}
