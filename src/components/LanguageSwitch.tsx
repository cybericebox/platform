"use client"

import { Fragment } from "react"
import { usePathname } from "next/navigation"

import { pageIn, type Lang } from "@/lib/language"
import { switchLanguage } from "@/i18n/switchLanguage"
import { loadCatalog } from "@/i18n/t"
import { cn } from "@/utils/cn"
import { useLang, useT } from "@/i18n/useT"

// Each label is written in its own language in both catalogs.
export const LANGUAGE_OPTIONS: { value: Lang; label: string }[] = [
  { value: "uk", label: "lang.uk" },
  { value: "en", label: "lang.en" },
]

/** Fetch the other catalog as soon as a switch is likely, so the click answers at once. */
export function preloadLanguage(lang: Lang): void {
  loadCatalog(lang).catch(() => {})
}

// «Українська · English», as on the landing: the current one reads as text, the other is a link to the same page
// (the click changes the texts in place instead).
// `onMass` = placed on the brand mass (panel footer).
export function LanguageSwitch({ className, onMass = false }: { className?: string; onMass?: boolean }) {
  const t = useT()
  const lang = useLang()
  const pathname = usePathname() || "/"
  return (
    <nav aria-label={t("lang.label")} className={cn("inline-flex items-center gap-2", className)}>
      {LANGUAGE_OPTIONS.map(({ value, label }, index) => (
        <Fragment key={value}>
          {index > 0 && <span aria-hidden="true">·</span>}
          {/* the same element for both, so a switch in place keeps it, with the focus on it */}
          <a
            // without JavaScript the link still opens the page; the click keeps everything and only changes the texts
            href={value === lang ? undefined : pageIn(value, { pathname, search: "", hash: "" })}
            tabIndex={0}
            lang={value}
            hrefLang={value}
            aria-current={value === lang ? "true" : undefined}
            className={value === lang
              ? cn("font-medium", onMass ? "text-on-brand" : "text-ink")
              : cn("ib-tap", onMass ? "text-on-brand-2 hover:text-on-brand" : "hover:text-ink")}
            onClick={(event) => { event.preventDefault(); if (value !== lang) void switchLanguage(value) }}
            onPointerEnter={() => preloadLanguage(value)}
            onFocus={() => preloadLanguage(value)}
          >
            {t(label)}
          </a>
        </Fragment>
      ))}
    </nav>
  )
}
