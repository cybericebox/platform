"use client"

import { Fragment } from "react"
import { usePathname } from "next/navigation"
import { t } from "@/i18n/t"
import { LANG, pageIn, switchLanguage, type Lang } from "@/lib/language"
import { cn } from "@/utils/cn"

// Each label is written in its own language in both catalogs.
export const LANGUAGE_OPTIONS: { value: Lang; label: string }[] = [
  { value: "uk", label: "lang.uk" },
  { value: "en", label: "lang.en" },
]

// «Українська · English», as on the landing: the current one is text, the other a link to the same page.
// `onMass` = placed on the brand mass (panel footer).
export function LanguageSwitch({ className, onMass = false }: { className?: string; onMass?: boolean }) {
  const pathname = usePathname() || "/"
  return (
    <nav aria-label={t("lang.label")} className={cn("inline-flex items-center gap-2", className)}>
      {LANGUAGE_OPTIONS.map(({ value, label }, index) => (
        <Fragment key={value}>
          {index > 0 && <span aria-hidden="true">·</span>}
          {value === LANG ? (
            <span lang={value} aria-current="true" className={cn("font-medium", onMass ? "text-on-brand" : "text-ink")}>{t(label)}</span>
          ) : (
            <a
              // without JavaScript the link still opens the page; the click also keeps the query and remembers the choice
              href={pageIn(value, { pathname, search: "", hash: "" })}
              lang={value}
              hrefLang={value}
              className={cn("ib-tap", onMass ? "text-on-brand-2 hover:text-on-brand" : "hover:text-ink")}
              onClick={(event) => { event.preventDefault(); switchLanguage(value) }}
            >
              {t(label)}
            </a>
          )}
        </Fragment>
      ))}
    </nav>
  )
}
