"use client"

// What the shared user menus (the other files of this folder) takes from this site. Only this file differs
// between the frontends; it keeps the same exports everywhere.

import { cloneElement, type ReactElement } from "react"
import { useRouter } from "next/navigation"

import { getInbox, getInboxSince, markInboxAllRead, markInboxRead, resolveInboxRequest } from "@/api/inbox"
import { EventLoadError } from "@/components/event/EventLoadError"
import { EventLoading } from "@/components/event/EventLoading"
import { LANGUAGE_OPTIONS, preloadLanguage } from "@/components/event/LanguageSwitch"
import { useDraftNavigation } from "@/components/event/manage/manualDraft"
import { useThemeChoice as useSiteThemeChoice } from "@/components/event/ThemeToggle"
import { EmptyState } from "@/components/ui/EmptyState"
import { EventTooltip } from "@/components/ui/EventTooltip"
import { apiErrorText } from "@/i18n/apiError"
import { keepBrand } from "@/i18n/brand"
import { switchLanguage } from "@/i18n/switchLanguage"
import { useLang, useT } from "@/i18n/useT"
import { getLocale, type Lang } from "@/utils/language"
import { functionalAllowed } from "@/utils/consent"
import { pulseNow as pulseEventNow, subscribePulse } from "@/utils/pulse"
import { STORAGE_INBOX_READ } from "@/utils/storageKeys"
import type { ThemeChoice } from "@/utils/theme"

export const SITE: string = "event"
export const INBOX_READ_KEY: string = STORAGE_INBOX_READ
export const canStore = (): boolean => functionalAllowed()

export function useThemeChoice(): readonly [string | null, (value: string) => void] {
  const [choice, pick] = useSiteThemeChoice()
  return [choice, (value) => pick(value as ThemeChoice)] as const
}

export function useHeaderText() {
  useLang()
  return { t: useT() as (key: string, vars?: Record<string, string | number>) => string, locale: getLocale(), keepBrand, errorText: (error: unknown): string => apiErrorText(error) }
}

// The event site reads the inbox through its own validated client (api/inbox).
const BASE = "/api/notifications/inbox"
const idOf = (path: string, action: string) => decodeURIComponent(path.slice(BASE.length + 1, -(action.length + 1)))
export const api = {
  get: <T,>(path: string): Promise<T> => {
    const query = path.slice(BASE.length)
    const params = new URLSearchParams(query)
    const since = params.get("since")
    return (since === null ? getInbox(query) : getInboxSince(params.get("event") ?? undefined, since)) as Promise<T>
  },
  patch: (path: string): Promise<unknown> => path.startsWith(`${BASE}/read-all`)
    ? markInboxAllRead(path.slice(`${BASE}/read-all`.length))
    : markInboxRead(idOf(path, "read")),
  post: (path: string): Promise<unknown> => resolveInboxRequest(idOf(path, "resolve")),
}

export function subscribeInbox(eventId: string | undefined, listener: (inbox: { Cursor: string; Unread: number }) => void): () => void {
  return subscribePulse(eventId ?? "", (pulse) => { if (pulse.Inbox) listener(pulse.Inbox) })
}
export function pulseNow(eventId?: string): void {
  pulseEventNow(eventId ?? "")
}

/** Runs `go` before leaving the page; a site with unsaved drafts asks first. */
export function useLeaveGuard(): (go: () => void) => void {
  return useDraftNavigation()
}

export function Loader({ label }: { label: string; small?: boolean }) {
  return <EventLoading compact label={label} />
}
export function Empty({ message }: { message: string }) {
  return <EmptyState tray message={message} />
}
export function LoadFailed({ message, onRetry }: { message: string; error: unknown; onRetry: () => void }) {
  return <EventLoadError compact message={message} onRetry={onRetry} />
}
export function Tooltip({ content, children, below = false, off = false }: { content: string; children: ReactElement<{ "aria-describedby"?: string }>; below?: boolean; off?: boolean }) {
  return <EventTooltip content={content} placement={below ? "bottom" : "top"} className={off ? "is-dismissed" : undefined}>{(id) => cloneElement(children, { "aria-describedby": id })}</EventTooltip>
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
  const router = useRouter()
  return {
    label: t("lang.label"),
    value: lang,
    options: LANGUAGE_OPTIONS.map(({ value, label }) => ({ value, label: t(label) })),
    choose: (value) => { if (value !== lang) void switchLanguage(value as Lang, router.refresh) },
    preload: () => preloadLanguage(lang === "uk" ? "en" : "uk"),
  }
}
