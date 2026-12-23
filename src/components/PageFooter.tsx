import { t } from "@/i18n/t"
import { cn } from "@/utils/cn"
import { ThemeSwitch } from "@/components/ThemeToggle"
import { FeedbackLink } from "@/components/FeedbackLink"
import { EmailOff } from "@/components/EmailOff"
import { CookieSettingsLink } from "@/components/CookieSettingsLink"
import { YEAR } from "@/lib/year"

// The Privacy Policy and Terms links lead to NEXT_PUBLIC_PRIVACY_URL and NEXT_PUBLIC_TERMS_URL. Both anchors are always in the markup; a link
// whose setting is empty is hidden by src/styles/cfg.css (cfg-privacy, cfg-terms).
export function LegalLinks({ className }: { className?: string }) {
  return (
    <>
      <a href={process.env.NEXT_PUBLIC_PRIVACY_URL} className={cn("cfg-privacy", className)}>{t("footer.privacy")}</a>
      <a href={process.env.NEXT_PUBLIC_TERMS_URL} className={cn("cfg-terms", className)}>{t("footer.terms")}</a>
    </>
  )
}

// Legal links, cookie settings and feedback, all in one style: underlined on hover only (the cookie link's own
// stylesheet underlines it, so the choice is forced here).
function ServiceLinks() {
  return (
    <>
      <LegalLinks className="ib-tap hover:text-ink hover:underline" />
      <CookieSettingsLink className="ib-tap no-underline! hover:text-ink hover:underline!" />
      <EmailOff><FeedbackLink className="ib-tap hover:text-ink hover:underline" /></EmailOff>
    </>
  )
}

// The footer of every ID page without a session that has no brand panel (and of the narrow auth layout): the links
// and the theme switch.
export function PageFooter({ className }: { className?: string }) {
  return (
    <footer className={cn("flex flex-col items-center gap-3 px-6 pb-5 pt-4 text-xs text-dim", className)}>
      <ServiceLinks />
      <ThemeSwitch />
    </footer>
  )
}

// The footer of signed-in pages: one quiet line as wide as the content. The theme lives in the account menu.
export function AccountFooter() {
  return (
    <footer className="mx-auto w-full max-w-4xl px-4 pb-5 pt-2 text-xs text-dim sm:px-6">
      <div className="flex flex-col items-start gap-4 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
        <span className="whitespace-nowrap">{t("authPanel.legalPlain", { year: YEAR })}</span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-4">
          <ServiceLinks />
        </div>
      </div>
    </footer>
  )
}
