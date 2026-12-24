"use client"

import {Fragment} from "react"
import {useRouter} from "next/navigation"
import {loadCatalog} from "@/i18n/catalogs"
import {switchLanguage} from "@/i18n/switchLanguage"
import {useLang, useT} from "@/i18n/useT"
import type {Lang} from "@/utils/language"

// Each language is named in itself, in both catalogs (no flags: a flag is a country, not a language).
export const LANGUAGE_OPTIONS: {value: Lang; label: string}[] = [{value: "uk", label: "lang.uk"}, {value: "en", label: "lang.en"}]

/** Fetch the other catalog as soon as a switch is likely, so the click answers at once. */
export function preloadLanguage(lang: Lang): void {
    loadCatalog(lang).catch(() => {})
}

// «Українська · English» in the footer, as on the landing and ID: for a guest, who has no account menu.
export function LanguageSwitch() {
    const t = useT()
    const lang = useLang()
    const router = useRouter()
    return <div className="ib-footer__lang" role="group" aria-label={t("lang.label")}>
        {LANGUAGE_OPTIONS.map(({value, label}, index) => <Fragment key={value}>
            {index > 0 && <span aria-hidden="true">·</span>}
            <button type="button" lang={value} aria-pressed={value === lang} onPointerEnter={() => preloadLanguage(value)} onFocus={() => preloadLanguage(value)}
                onClick={() => {if (value !== lang) void switchLanguage(value, router.refresh);}}>{t(label)}</button>
        </Fragment>)}
    </div>
}
