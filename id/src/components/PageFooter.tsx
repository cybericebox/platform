"use client"

import { cn } from "@/utils/cn"
import { ThemeSwitch } from "@/components/ThemeToggle"
import { LanguageSwitch } from "@/components/LanguageSwitch"
import { FeedbackLink } from "@/components/FeedbackLink"
import { EmailOff } from "@/components/EmailOff"
import { CookieSettingsLink } from "@/components/CookieSettingsLink"
import { useT } from "@/i18n/useT"

// The Privacy Policy and Terms links lead to NEXT_PUBLIC_PRIVACY_URL and NEXT_PUBLIC_TERMS_URL. Both anchors are always in the markup; a link
// whose setting is empty is hidden by src/styles/cfg.css (cfg-privacy, cfg-terms).
export function LegalLinks({ className }: { className?: string }) {
  const t = useT()
  return (
    <>
      <a href={process.env.NEXT_PUBLIC_PRIVACY_URL} className={cn("cfg-privacy", className)}>{t("footer.privacy")}</a>
      <a href={process.env.NEXT_PUBLIC_TERMS_URL} className={cn("cfg-terms", className)}>{t("footer.terms")}</a>
    </>
  )
}

// The four links of every footer: the legal ones in the left column, the cookie settings and the feedback in the right.
// The column flow closes the place of a link that is hidden; without both legal links src/styles/cfg.css
// (cfg-footer-links) puts the other two in one row. `className` says from which width there are two columns.
export function FooterLinks({ className, linkClassName }: { className?: string; linkClassName?: string }) {
  return (
    <div className={cn("cfg-footer-links grid", className)}>
      <LegalLinks className={linkClassName} />
      <CookieSettingsLink className={linkClassName} />
      <EmailOff><FeedbackLink className={linkClassName} /></EmailOff>
    </div>
  )
}

// The one footer of every ID page that has no brand panel (and of the narrow auth layout): legal links, cookie
// settings, feedback, theme, language.
export function PageFooter({ className }: { className?: string }) {
  return (
    <footer className={cn("flex flex-col items-center gap-4 px-3 pb-5 pt-4 text-xs text-dim", className)}>
      {/* two columns from the width that holds the longest pair of texts */}
      <FooterLinks
        className="justify-items-center gap-3 min-[390px]:grid-flow-col min-[390px]:grid-rows-2 min-[390px]:justify-items-start min-[390px]:gap-x-4 sm:gap-x-10"
        linkClassName="ib-tap hover:text-ink"
      />
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-3">
        <ThemeSwitch />
        <LanguageSwitch />
      </div>
    </footer>
  )
}
