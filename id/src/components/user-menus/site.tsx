"use client"

// What the shared user menus (the other files of this folder) takes from this site. Only this file differs
// between the frontends; it keeps the same exports everywhere.

import type { ReactElement } from "react"

import { apiGet, apiPatch, apiPost } from "@/api/client"
import { LANGUAGE_OPTIONS, preloadLanguage } from "@/components/LanguageSwitch"
import { useThemeChoice } from "@/components/ThemeToggle"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { Spinner } from "@/components/ui/spinner"
import { Tooltip as SiteTooltip } from "@/components/ui/tooltip"
import { localizedError } from "@/i18n/apiError"
import { keepBrand } from "@/i18n/brand"
import { switchLanguage } from "@/i18n/switchLanguage"
import { getLocale } from "@/i18n/t"
import { useLang, useT } from "@/i18n/useT"
import { functionalAllowed } from "@/lib/consent"
import type { Lang } from "@/lib/language"
import { PULSE_SITE, pulseNow as pulseScopeNow, subscribePulse, type PulseInbox } from "@/lib/pulse"
import { STORAGE_INBOX_READ } from "@/lib/storageKeys"

export { useThemeChoice }

export const SITE: string = PULSE_SITE
export const INBOX_READ_KEY: string = STORAGE_INBOX_READ
export const canStore = (): boolean => functionalAllowed()

export function useHeaderText() {
  return { t: useT(), locale: getLocale(), keepBrand, errorText: (error: unknown): string => localizedError(error) }
}

export const api = {
  get: <T,>(path: string): Promise<T> => apiGet<T>(path),
  patch: (path: string): Promise<unknown> => apiPatch(path, {}),
  post: (path: string): Promise<unknown> => apiPost(path, {}),
}

export function subscribeInbox(eventId: string | undefined, listener: (inbox: PulseInbox) => void): () => void {
  return subscribePulse({ site: SITE, event: eventId }, (pulse) => { if (pulse.Inbox) listener(pulse.Inbox) })
}
export function pulseNow(eventId?: string): void {
  pulseScopeNow({ site: SITE, event: eventId })
}

/** Runs `go` before leaving the page; a site with unsaved drafts asks first. */
export function useLeaveGuard(): (go: () => void) => void {
  return (go) => go()
}

export function Loader({ label, small = false }: { label: string; small?: boolean }) {
  return <Spinner size={small ? "sm" : "lg"} label={label} />
}
export function Empty({ message }: { message: string }) {
  return <EmptyState tray message={message} />
}
export function LoadFailed({ message, error, onRetry }: { message: string; error: unknown; onRetry: () => void }) {
  return <LoadError message={message} error={error} compact onRetry={onRetry} />
}
export function Tooltip({ content, children, below = false, off = false }: { content: string; children: ReactElement; below?: boolean; off?: boolean }) {
  return <SiteTooltip content={content} side={below ? "bottom" : "top"} align={below ? "center" : "start"} className={off ? "is-dismissed" : undefined}>{children}</SiteTooltip>
}

/** The language item of the account menu; null on a site that has one language only. */
export function useLanguageChoice(): null | {
  label: string
  value: string
  options: { value: string; label: string }[]
  choose: (value: string) => void
  preload: () => void
} {
  const t = useT()
  const lang = useLang()
  return {
    label: t("lang.label"),
    value: lang,
    options: LANGUAGE_OPTIONS.map(({ value, label }) => ({ value, label: t(label) })),
    choose: (value) => { if (value !== lang) void switchLanguage(value as Lang) },
    preload: () => preloadLanguage(lang === "uk" ? "en" : "uk"),
  }
}
