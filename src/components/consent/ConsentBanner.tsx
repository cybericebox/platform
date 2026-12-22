"use client"

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { t } from "@/i18n/t"
import {
  ACCEPT_ALL,
  NECESSARY_ONLY,
  CONSENT_CHANGE_EVENT,
  CONSENT_OPEN_EVENT,
  POLICY_LINK_ATTRS,
  readConsent,
  saveConsent,
  shouldShowBanner,
  type ConsentPrefs,
} from "@/lib/consent"
import "@/styles/consent.css"

function subscribe(onChange: () => void) {
  window.addEventListener(CONSENT_CHANGE_EVENT, onChange)
  return () => window.removeEventListener(CONSENT_CHANGE_EVENT, onChange)
}
// A primitive snapshot: "none" = no choice yet; "ssr" = server render, cookie unknown (render nothing).
const snapshot = () => {
  const prefs = readConsent()
  return prefs ? (prefs.analytics ? "granted" : "denied") : "none"
}
const serverSnapshot = () => "ssr"

// A message with a {link} placeholder, the link inserted in place (t() has no rich variant).
function withLink(key: string, link: ReactNode) {
  const [before, after = ""] = t(key).split("{link}")
  return (
    <>
      {before}
      {link}
      {after}
    </>
  )
}

const BOX =
  "fixed inset-x-2 bottom-2 z-(--ib-z-consent) mx-auto rounded-md border border-border bg-card text-sm leading-relaxed text-muted-foreground focus-visible:outline-2 focus-visible:outline-[var(--ib-action)] sm:inset-x-4 sm:bottom-4"

// Cookie consent in two layers, fixed to the bottom, non-blocking.
// 1. Banner: a general line with the policy link and "Customize" (opens the panel), then two equal buttons:
//    "Necessary only" and "Accept all" (refusing takes one step, like accepting).
// 2. Panel: categories ("Necessary" — always on; "Analytics" — off by default),
//    “Save choice” and “Accept all”.
// The Cookie Policy link is NEXT_PUBLIC_COOKIES_URL; with it empty the link and the “Learn more” line are hidden by src/styles/cfg.css.
// Shown when GA is configured and no choice exists; “Cookie settings” opens the panel.
// Esc never counts as consent: it steps back from the panel, or closes a panel opened from settings.
export function ConsentBanner({ gaId }: { gaId?: string }) {
  const stored = useSyncExternalStore(subscribe, snapshot, serverSnapshot)
  // null = follow the stored choice; "panel" = preferences open.
  const [layer, setLayer] = useState<"banner" | "panel" | null>(null)
  const [analytics, setAnalytics] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const returnToRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const onOpen = () => {
      returnToRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setAnalytics(readConsent()?.analytics ?? false)
      setLayer("panel")
    }
    window.addEventListener(CONSENT_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, onOpen)
  }, [])

  // The panel was opened on request: move focus into it. Shown on load: leave focus where it is.
  useEffect(() => {
    // stepping from the panel back to the banner keeps focus inside the consent UI
    if (layer === "panel" || layer === "banner") rootRef.current?.focus()
  }, [layer])

  const close = () => {
    setLayer(null)
    returnToRef.current?.focus()
    returnToRef.current = null
  }
  const choose = (prefs: ConsentPrefs) => {
    saveConsent(prefs)
    close()
  }

  if (stored === "ssr") return null
  const asking = shouldShowBanner(gaId, stored === "none" ? null : { analytics: stored === "granted" })
  const shown = layer ?? (asking ? "banner" : null)
  if (!shown) return null

  const policyLink = (
    // New tab; the click must not reach any outer handler, so the banner/panel and its toggles stay.
    <a
      href={process.env.NEXT_PUBLIC_COOKIES_URL}
      {...POLICY_LINK_ATTRS}
      aria-label={t("consent.policyLinkNewTab")}
      onClick={(e) => e.stopPropagation()}
      className="cfg-cookies text-foreground underline underline-offset-[3px]"
    >
      {t("consent.policyLink")}
    </a>
  )

  if (shown === "banner") {
    // phones: one short line; the policy link is its first words
    const policyLinkShort = (
      <a href={process.env.NEXT_PUBLIC_COOKIES_URL} className="cfg-cookies" {...POLICY_LINK_ATTRS} aria-label={t("consent.policyLinkShortNewTab")} onClick={(e) => e.stopPropagation()}>
        {t("consent.policyLinkShort")}
      </a>
    )
    const [shortBefore, shortAfter = ""] = t("consent.textShort").split("{link}")
    return (
      <div ref={rootRef} className="cb-consent" role="dialog" aria-modal="false" aria-label={t("consent.label")} aria-live="polite" tabIndex={-1}>
        <p className="cb-consent__text">
          <span className="cb-consent__full">{withLink("consent.text", policyLink)}</span>
          <span className="cb-consent__short">{shortBefore}{policyLinkShort}{shortAfter}</span>
          <span className="cb-consent__sep" aria-hidden="true">·</span>
          <button type="button" className="cb-consent__more" onClick={() => setLayer("panel")}>
            {t("consent.customize")}
          </button>
        </p>
        <div className="cb-consent__actions">
          <Button type="button" onClick={() => choose(NECESSARY_ONLY)}>{t("consent.necessaryOnly")}</Button>
          <Button type="button" onClick={() => choose(ACCEPT_ALL)}>{t("consent.acceptAll")}</Button>
        </div>
      </div>
    )
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return
    if (asking) setLayer("banner")
    else close()
  }
  const categories = [
    { key: "necessary", checked: true, disabled: true, onChange: () => {} },
    { key: "analytics", checked: analytics, disabled: false, onChange: setAnalytics },
  ]

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby="cb-consent-title"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={`${BOX} max-h-[calc(100dvh-2rem)] max-w-[360px] overflow-y-auto p-5`}
    >
      <p id="cb-consent-title" className="text-base font-semibold text-foreground">
        {t("consent.panelTitle")}
      </p>
      <ul className="mt-3">
        {categories.map((c) => (
          <li key={c.key} className="flex items-center justify-between gap-4 border-t border-border py-3">
            <span>
              <span className="block font-medium text-foreground">{t(`consent.${c.key}.title`)}</span>
              <span className="block text-xs">{t(`consent.${c.key}.text`)}</span>
            </span>
            <Switch checked={c.checked} disabled={c.disabled} onCheckedChange={c.onChange} aria-label={t(c.key === "necessary" ? "consent.necessary.switch" : `consent.${c.key}.title`)} />
          </li>
        ))}
      </ul>
      <p className="cfg-cookies border-t border-border pt-3 text-xs">{withLink("consent.policy", policyLink)}</p>
      <div className="mt-4 flex items-center justify-end gap-2">
        <Button type="button" variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={() => choose({ analytics })}>
          {t("consent.saveChoice")}
        </Button>
        <Button type="button" size="sm" className="flex-1 sm:flex-none" onClick={() => choose(ACCEPT_ALL)}>
          {t("consent.acceptAll")}
        </Button>
      </div>
    </div>
  )
}
