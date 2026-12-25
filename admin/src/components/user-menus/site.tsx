"use client"

// What the shared user menus (the other files of this folder) takes from this site. Only this file differs
// between the frontends; it keeps the same exports everywhere.

import type { ReactElement } from "react"

import { apiGet, apiPatch, apiPost } from "@/api/client"
import { PULSE_SITE } from "@/api/notifications/pulse"
import { getPulseLoop } from "@/lib/pulse"
import { useThemeChoice as useSiteThemeChoice } from "@/components/shell/ThemeSwitch"
import { EmptyState } from "@/components/ui/empty-state"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { LoadError } from "@/components/ui/load-error"
import { Spinner } from "@/components/ui/spinner"
import { localizedError } from "@/i18n/apiError"
import { keepBrand } from "@/i18n/brand"
import { switchLanguage } from "@/i18n/switchLanguage"
import { loadCatalog } from "@/i18n/catalogs"
import { useLang, useT } from "@/i18n/useT"
import { getLocale, type Lang } from "@/lib/language"
import { functionalAllowed } from "@/lib/consent"
import type { ThemeChoice } from "@/lib/theme"
import { STORAGE_INBOX_READ } from "@/lib/storageKeys"

export const SITE: string = PULSE_SITE
export const INBOX_READ_KEY: string = STORAGE_INBOX_READ
export const canStore = (): boolean => functionalAllowed()

export function useThemeChoice(): readonly [string | null, (value: string) => void] {
  const [choice, pick] = useSiteThemeChoice()
  return [choice, (value) => pick(value as ThemeChoice)] as const
}

export function useHeaderText() {
  useLang()
  return { t: useT(), locale: getLocale(), keepBrand, errorText: (error: unknown): string => localizedError(error) }
}

export const api = {
  get: <T,>(path: string): Promise<T> => apiGet<T>(path),
  patch: (path: string): Promise<unknown> => apiPatch(path, {}),
  post: (path: string): Promise<unknown> => apiPost(path, {}),
}

export function subscribeInbox(eventId: string | undefined, listener: (inbox: { Cursor: string; Unread: number }) => void): () => void {
  return getPulseLoop(eventId).subscribe((pulse) => { if (pulse.Inbox) listener(pulse.Inbox) })
}
export function pulseNow(eventId?: string): void {
  getPulseLoop(eventId).pulseNow(true)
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
// The header's hint flips below by itself at the top of the page; `off` keeps it away while its window is open.
export function Tooltip({ content, children, off = false }: { content: string; children: ReactElement; below?: boolean; off?: boolean }) {
  return <HoverTooltip text={content} off={off}>{children}</HoverTooltip>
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
    // each language is named in itself, in both catalogs
    options: [{ value: "uk", label: t("lang.uk") }, { value: "en", label: t("lang.en") }],
    choose: (value) => { if (value !== lang) void switchLanguage(value as Lang) },
    // fetch the other catalog when the list opens, so the click answers at once
    preload: () => { loadCatalog(lang === "uk" ? "en" : "uk").catch(() => {}) },
  }
}
