"use client"

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import {
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ShieldCheck,
  DatabaseZap,
  User as UserIcon,
  type LucideIcon,
} from "lucide-react"

import { Wordmark } from "@/components/brand/Wordmark"
import { apiGet, mediaUrl } from "@/api/client"
import { safeReturnTo } from "@/lib/auth"
import { backLabel } from "@/lib/backLink"
import { useBackLink } from "@/lib/useBackLink"
import { Tooltip } from "@/components/ui/tooltip"
import { ErrorScreen } from "@/components/ErrorPage"
import { isBackendUnreachable, onServiceRestored, reportServiceUnavailable } from "@/lib/serviceStatus"
import { PageLoader } from "@/components/ui/spinner"
import { t } from "@/i18n/t"
import type { Account } from "@/components/profile/types"
import { ProfileTab } from "@/components/profile/ProfileTab"
import { LoginSecurityTab } from "@/components/profile/LoginSecurityTab"
import { sectionOf, type Section } from "@/components/profile/SecurityPage"
import { PrivacyTab } from "@/components/profile/PrivacyTab"
import { InboxButton } from "@/components/profile/InboxButton"
import { AccountMenu } from "@/components/profile/AccountMenu"
import { initials } from "@/lib/initials"
import { useMediaQuery } from "@/lib/useMediaQuery"
import { focusTab, nextTabIndex } from "@/lib/tablist"
import { clearAccountDrafts } from "@/lib/drafts"

const BACK_ARROW_CLASS = "ib-tap inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-dim hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-action"

type TabKey = "profile" | "security" | "privacy"

const TABS: { key: TabKey; label: string; desc: string; icon: LucideIcon }[] = [
  { key: "profile", label: "profile.tab.profile", desc: "profile.tab.profile.desc", icon: UserIcon },
  { key: "security", label: "profile.tab.security", desc: "profile.tab.security.desc", icon: ShieldCheck },
  { key: "privacy", label: "profile.tab.privacy", desc: "profile.tab.privacy.desc", icon: DatabaseZap },
]

// Tabs of earlier versions (old links, the Google link callback) are pages of "Sign-in and security" now.
const LEGACY_TABS: Record<string, { tab: TabKey; section: Section | null }> = {
  account: { tab: "security", section: null },
  connections: { tab: "security", section: "google" },
  sessions: { tab: "security", section: "sessions" },
}

const tabId = (key: TabKey) => `profile-tab-${key}`
const panelId = (key: TabKey) => `profile-panel-${key}`

function ProfileShell() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const isDesktop = useMediaQuery("(min-width: 768px)")
  // The Google link callback's error code (?error=link_failed / email_mismatch).
  const errorParam = searchParams.get("error")
  const linkError = errorParam === "link_failed" || errorParam === "email_mismatch" ? errorParam : null
  // return_to: rendered as a "Back" affordance when present. Sanitized via
  // safeReturnTo (same-platform https only) to prevent open-redirect / javascript:
  // URL injection; an invalid value falls back to "" so the Back link is hidden.
  const returnTo = safeReturnTo(searchParams.get("return_to") ?? "", "")
  // Coming from admin, an event site or the catalog (return_to, else the referrer; kept for the
  // tab): the arrow leads there with a destination tooltip. Otherwise it stays the plain Back.
  const back = useBackLink(searchParams.get("return_to"))
  const backKey = backLabel(back)

  // The section lives in the URL (?tab=): reload, Back and a shared link keep the place. Without ?tab= desktop shows
  // the first section and mobile shows the list of sections.
  const requestedTab = searchParams.get("tab")
  const legacy = requestedTab ? LEGACY_TABS[requestedTab] : undefined
  const urlTab = TABS.find((x) => x.key === requestedTab)?.key ?? legacy?.tab ?? null
  // Coming back from a failed "Connect Google" lands on the sign-in and security section.
  const tab: TabKey | null = urlTab ?? (linkError ? "security" : null)
  const active: TabKey = tab ?? "profile"
  // The page inside "Sign-in and security" (&section=); an unknown one shows the list.
  const sectionParam = searchParams.get("section")
  const section: Section | null = tab !== "security" ? null : sectionParam !== null ? sectionOf(sectionParam) : legacy?.section ?? (linkError ? "google" : null)

  const go = (next: URLSearchParams, mode: "push" | "replace") => {
    const query = next.toString()
    const href = query ? `${pathname}?${query}` : pathname
    if (mode === "push") router.push(href, { scroll: false })
    else router.replace(href, { scroll: false })
  }

  const selectTab = (key: TabKey | null, mode: "push" | "replace") => {
    const next = new URLSearchParams(searchParams.toString())
    next.delete("section")
    if (key) next.set("tab", key)
    else next.delete("tab")
    go(next, mode)
  }

  // A page opened from the list pushed one entry: its back button goes back to it, so the browser's history has no
  // list → page → list loop. A page that came from a link replaces its entry with the list.
  const pageFromListRef = useRef(false)
  useEffect(() => {
    if (section === null) pageFromListRef.current = false
  }, [section])
  const openPage = (key: Section, mode: "push" | "replace" = "push") => {
    const next = new URLSearchParams(searchParams.toString())
    next.delete("error")
    next.set("tab", "security")
    next.set("section", key)
    if (mode === "push") pageFromListRef.current = section === null
    go(next, mode)
  }
  const closePage = () => {
    if (pageFromListRef.current) {
      pageFromListRef.current = false
      router.back()
      return
    }
    const next = new URLSearchParams(searchParams.toString())
    next.delete("error")
    next.delete("section")
    next.set("tab", "security")
    go(next, "replace")
  }

  // A section opened from the list pushed one entry: "Back to sections" goes back to it (no list → section → list
  // loop in the history); a section that came from a link replaces its entry with the list.
  const openedFromListRef = useRef(false)
  const openSection = (key: TabKey) => {
    openedFromListRef.current = true
    selectTab(key, "push")
  }
  const backToSections = () => {
    if (openedFromListRef.current) {
      openedFromListRef.current = false
      router.back()
    } else {
      selectTab(null, "replace")
    }
  }

  // Mobile master-detail focus: the opened section takes focus, closing returns it to its row.
  const detailRef = useRef<HTMLDivElement>(null)
  const rowsRef = useRef(new Map<TabKey, HTMLButtonElement>())
  const lastOpenedRef = useRef<TabKey | null>(null)
  const mobileDetail = isDesktop ? null : tab
  useEffect(() => {
    if (mobileDetail) {
      lastOpenedRef.current = mobileDetail
      // an open page of "Sign-in and security" has already focused its own title
      if (!detailRef.current?.contains(document.activeElement)) detailRef.current?.focus()
    } else if (lastOpenedRef.current) {
      rowsRef.current.get(lastOpenedRef.current)?.focus()
      lastOpenedRef.current = null
    }
  }, [mobileDetail])

  // Another tab or an opened page starts at its top, never under the bar. Going back to the list keeps the place
  // of the row that takes the focus.
  const viewRef = useRef({ tab: active, detail: mobileDetail, section })
  useEffect(() => {
    const previous = viewRef.current
    viewRef.current = { tab: active, detail: mobileDetail, section }
    if (previous.tab !== active || previous.detail !== mobileDetail || (section !== null && previous.section !== section)) {
      document.documentElement.scrollTop = 0
    }
  }, [active, mobileDetail, section])

  const [account, setAccount] = useState<Account | null>(null)
  const [loadError, setLoadError] = useState<{ error: unknown } | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const load = useCallback(async () => {
    setIsLoading(true)
    try {
      const data = await apiGet<Account>("/api/auth/account")
      // before the sections mount and restore their drafts: drafts of another account (a switch in this tab) go
      clearAccountDrafts(data.ID)
      setAccount(data)
      setLoadError(null)
    } catch (err) {
      // A 401 is handled centrally by the api client (auto-redirect to sign-in).
      // The backend cannot be reached: the service gate probes once after the grace period and shows its overlay, the loader stays, and the refetch on restore runs the check again.
      if (isBackendUnreachable(err)) { reportServiceUnavailable(); setLoadError(null); return }
      setLoadError({ error: err })
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // Backend came back after an outage (the app-wide overlay handled it) → refetch.
  useEffect(() => onServiceRestored(() => void load()), [load])

  // Only show the full-page loading state on the INITIAL load. A refetch (e.g.
  // after an avatar upload) keeps the rendered profile mounted, so the avatar
  // doesn't unmount/remount and flash the initials placeholder before the image.
  // Keep the error page (not the loader) during its own background retries.
  if (isLoading && !account && !loadError) {
    return <PageLoader />
  }

  if (!account) {
    // A failed session check (5xx, network) shows the error page with a retry, never an endless
    // loader. The app-wide overlay (ServiceStatusGate) may come on top of it; a refetch on restore
    // clears it. A 401 never lands here: the api client redirects to sign-in.
    if (!loadError) return <PageLoader />
    return <ErrorScreen onRetry={load} error={loadError.error} title={t("profile.loadError")} />
  }

  // Render the content for a given tab — shared by the desktop pane and the
  // mobile detail view (account is non-null past the guards above).
  const renderTab = (key: TabKey) => {
    switch (key) {
      case "profile":
        return <ProfileTab account={account} onUpdated={load} />
      case "security":
        return <LoginSecurityTab account={account} linkError={linkError} section={section} onOpen={openPage} onBack={closePage} onUpdated={load} />
      case "privacy":
        return <PrivacyTab account={account} />
    }
  }

  // Who is signed in: at the top of the left column, and above the list of tabs on a phone.
  const name = `${account.FirstName} ${account.LastName}`.trim()
  const identity = (
    <div data-identity className="flex min-w-0 items-center gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-sm font-semibold text-on-brand">
        {account.Picture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={mediaUrl(account.Picture)}
            alt=""
            className="h-full w-full object-cover"
            referrerPolicy="no-referrer"
            fetchPriority="high"
            decoding="async"
          />
        ) : (
          initials(account.FirstName, account.LastName, account.Email)
        )}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-ink" data-overflow-tip={name}>{name}</p>
        <p className="truncate text-xs text-dim" data-overflow-tip={account.Email}>{account.Email}</p>
      </div>
    </div>
  )

  // The page title with the way back to the site the person came from: in the left column on a desktop (so nothing
  // slides under it while the right column scrolls), above the content on a phone.
  const heading = (
        <div className="flex items-center gap-3">
          {back && backKey ? (
            <Tooltip content={t(backKey)} align="start">
              <a href={back.href} aria-label={t(backKey)} className={BACK_ARROW_CLASS}><ArrowLeft size={18} aria-hidden="true" /></a>
            </Tooltip>
          ) : returnTo && (
            <Tooltip content={t("common.back")} align="start">
              <Link href={returnTo} aria-label={t("common.back")} className={BACK_ARROW_CLASS}><ArrowLeft size={18} aria-hidden="true" /></Link>
            </Tooltip>
          )}
          <h1 className="text-2xl font-semibold">{t("profile.heading")}</h1>
        </div>
  )

  return (
    <>
    {/* The bar of an event site: the whole window, opaque, stays at the top; its content is as wide as the page. */}
    <header data-topbar className="sticky top-0 z-[var(--z-topbar)] shrink-0 border-b border-line bg-surface">
      <div className="mx-auto flex h-14 w-full max-w-4xl items-center justify-between gap-3 px-4 sm:px-6 md:h-15">
        <Wordmark size="bar" />
        <div className="flex items-center gap-3">
          <InboxButton defaultTab="personal" />
          <AccountMenu account={account} />
        </div>
      </div>
    </header>
    {/* overflow-visible: the base style makes main a scroll box, which would stop the left column from sticking */}
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-4xl overflow-visible px-4 pb-10 pt-6 outline-none sm:px-6">
      {!isDesktop && <div className="mb-6">{heading}</div>}

      {/* One render of the active section (no hidden twin): desktop is a vertical tablist beside the panel,
          mobile is master-detail (the list of sections, then one section with a back button). */}
      {isDesktop ? (
        <div className="flex items-start gap-6">
          {/* stays under the bar while the right column scrolls; a very low window keeps only the bar */}
          <div data-side className="w-56 shrink-0 space-y-4 [@media(min-height:500px)]:sticky [@media(min-height:500px)]:top-[85px]">
          {heading}
          {identity}
          <div role="tablist" aria-orientation="vertical" aria-label={t("profile.tabs")} className="flex flex-col gap-1">
            {TABS.map((item, index) => (
              <button
                key={item.key}
                id={tabId(item.key)}
                type="button"
                role="tab"
                aria-selected={active === item.key}
                aria-controls={panelId(item.key)}
                tabIndex={active === item.key ? 0 : -1}
                onClick={() => selectTab(item.key, "replace")}
                onKeyDown={(event) => {
                  const to = nextTabIndex(event, index, TABS.length, "vertical")
                  if (to === null) return
                  event.preventDefault()
                  selectTab(TABS[to].key, "replace")
                  focusTab(event.currentTarget, to)
                }}
                className={
                  "rounded-md px-3 py-2 text-left text-sm transition-colors " +
                  (active === item.key
                    ? "bg-hover font-medium text-ink"
                    : "text-dim hover:bg-hover hover:text-ink")
                }
              >
                {t(item.label)}
              </button>
            ))}
          </div>
          </div>
          <div id={panelId(active)} role="tabpanel" aria-labelledby={tabId(active)} tabIndex={0} className="min-w-0 flex-1 outline-offset-4">
            {renderTab(active)}
          </div>
        </div>
      ) : mobileDetail === null ? (
        <div className="space-y-4">
        {identity}
        <ul className="space-y-2">
          {TABS.map((item) => (
            <li key={item.key}>
              <button
                ref={(node) => {
                  if (node) rowsRef.current.set(item.key, node)
                  else rowsRef.current.delete(item.key)
                }}
                type="button"
                onClick={() => openSection(item.key)}
                className="flex w-full items-center gap-3 rounded-lg border border-line bg-surface p-4 text-left transition-colors hover:bg-hover"
              >
                <item.icon className="h-5 w-5 shrink-0 text-dim" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{t(item.label)}</span>
                  <span className="block truncate text-xs text-dim">
                    {t(item.desc)}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-faint" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        </div>
      ) : (
        <div className="space-y-4">
          {/* a page has its own way back, one level at a time */}
          {section === null && (
            <button
              type="button"
              onClick={backToSections}
              className="inline-flex min-h-10 items-center gap-1 text-sm text-dim hover:text-ink"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              {t("profile.backToSections")}
            </button>
          )}
          <div
            ref={detailRef}
            role="region"
            aria-label={t(TABS.find((x) => x.key === mobileDetail)?.label ?? "")}
            tabIndex={-1}
            className="outline-none"
          >
            {renderTab(mobileDetail)}
          </div>
        </div>
      )}
    </main>
    </>
  )
}

export function ProfileScreen() {
  return (
    <Suspense fallback={<PageLoader />}>
      <ProfileShell />
    </Suspense>
  )
}
