"use client"
import { useT } from "@/i18n/useT"
import { cleanEventReturn } from "@/lib/returnOrigin"
import { useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { navGroupLabel, Sidebar } from "./Sidebar"
import { TopBar } from "./TopBar"
import { useRole } from "@/lib/useRole"
import { useAccess } from "@/lib/access"
import { ShellFrame } from "./ShellFrame"
import { BareShell } from "./BareShell"
import { ErrorPage } from "@/components/ErrorPage"
import { SiteBannerBar } from "./SiteBanner"
import { NoAccessScreen } from "./NoAccessScreen"
import { SignInRedirect } from "./SignInRedirect"
import { PageGate } from "./PageGate"
import { MobileDrawer } from "./MobileDrawer"
import { PageTitleContext, type PageMeta } from "./PageTitle"
import type { Crumb } from "@ui/controls/breadcrumbs"
import { routeTitleKey } from "./routeTitles"
import { useMediaQuery } from "./useMediaQuery"
import { useScrollMemory } from "./useScrollMemory"

// failure: the global error screen. The frame stands around it, with no loader, redirect or page in its place.
export function AdminShell({ children, failure }: { children?: React.ReactNode; failure?: React.ReactNode }) {
  const t = useT()
  const { role, identity, isLoading, error, retry } = useRole()
  useScrollMemory()
  // The event's ?from= is kept for the tab and leaves the address at once; the side menu reads it from there.
  useEffect(() => {
    let storage: Storage | null = null
    try { storage = window.sessionStorage } catch { /* Blocked storage: the address keeps it. */ }
    cleanEventReturn(window.location.search, storage)
  }, [])
  const access = useAccess()
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)
  // The phone menu opens under the header: its top is the bottom edge of the top bar (banners included), read when it
  // opens and on resize (the page behind does not scroll while it is open, so the header cannot move otherwise).
  const topBarRef = useRef<HTMLElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const [menuTop, setMenuTop] = useState(0)
  const measureMenuTop = () => setMenuTop(Math.max(0, Math.round(topBarRef.current?.getBoundingClientRect().bottom ?? 0)))
  useEffect(() => {
    if (!menuOpen) return
    window.addEventListener("resize", measureMenuTop)
    return () => window.removeEventListener("resize", measureMenuTop)
  }, [menuOpen])
  const desktop = useMediaQuery("(min-width: 768px)")
  // A page that knows its own title and trail (PageHeader with an event name) reports them; otherwise the route's section title is used.
  const [pageMeta, setPageMeta] = useState<PageMeta | null>(null)
  const pageTitle = pageMeta?.title ?? null
  const sectionKey = routeTitleKey(pathname)
  const sectionTitle = sectionKey ? t(sectionKey) : null
  useEffect(() => {
    const page = pageTitle ?? sectionTitle
    document.title = page ? t("admin.title.template", { page }) : t("meta.title")
  }, [pageTitle, sectionTitle, t])

  // The drawer only exists on narrow screens: widening the window closes it.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacts to the breakpoint, an external browser state
    if (desktop) setMenuOpen(false)
  }, [desktop])

  // The path in the phone's bar: the panel, the sidebar group, then the page's own trail (else the section as plain text).
  const groupKey = navGroupLabel(pathname)
  const trail: readonly Crumb[] = pageMeta?.crumbs ?? (sectionTitle ? [{ label: sectionTitle }] : [])
  const crumbs: readonly Crumb[] = groupKey ? [{ label: t(groupKey) }, ...trail] : [{ label: t("admin.shell.title"), href: "/dashboard" }, ...trail]

  // Until the session is known: the frame stands, only the content area waits.
  if (isLoading) {
    return <ShellFrame>{failure}</ShellFrame>
  }

  // The session check failed (5xx / network error): never the endless loader, the 500 block with a retry inside the frame.
  const sessionFailure = error ? <ErrorPage mode="page" status={500} title={t("error.page.title")} text={t("error.page.body")} error={error} report onRetry={retry} /> : null

  // Not authenticated (401) → straight to the id sign-in with return_to, behind the loader.
  if (!error && role === null) {
    return failure ? <ShellFrame>{failure}</ShellFrame> : <SignInRedirect />
  }

  // Authenticated but unprivileged (403) → the no-access screen (do NOT loop to sign-in).
  // By the new access model a role given on its own opens the panel too.
  if (role === "user" && access.held.size === 0) {
    if (failure) return <BareShell bar={<TopBar brand />}>{failure}</BareShell>
    return access.status === "loading" ? <ShellFrame /> : <NoAccessScreen />
  }

  return (
    <PageTitleContext.Provider value={setPageMeta}>
      <div className="flex h-dvh flex-col overflow-hidden">
        <SiteBannerBar />
        <div className="flex min-h-0 flex-1">
          <a className="ib-skip" href="#main">{t("admin.shell.skip")}</a>
          {desktop && <Sidebar account />}
          {!desktop && <MobileDrawer open={menuOpen} onOpenChange={setMenuOpen} onReturnFocus={() => menuButtonRef.current?.focus()} top={menuTop} />}
          <div className="flex min-w-0 flex-1 flex-col">
            {!desktop && <TopBar ref={topBarRef} menuRef={menuButtonRef} crumbs={crumbs} menuOpen={menuOpen} onMenuClick={() => { measureMenuTop(); setMenuOpen((open) => !open) }} />}
            <main key={identity} id="main" tabIndex={-1} data-admin-scroll-root className="relative min-h-0 flex-1 overflow-auto p-4 md:px-6 md:py-4">{failure ?? sessionFailure ?? <PageGate>{children}</PageGate>}</main>
          </div>
        </div>
      </div>
    </PageTitleContext.Provider>
  )
}
