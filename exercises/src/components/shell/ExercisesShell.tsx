"use client"
import { useT } from "@/i18n/useT"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { TopBar } from "./TopBar"
import { MyLabsProvider } from "./MyLabs"
import { Sidebar } from "./Sidebar"
import { MobileDrawer } from "./MobileDrawer"
import { useMediaQuery } from "./useMediaQuery"
import { useScrollMemory } from "./useScrollMemory"
import { SiteBanners } from "./SiteBanners"
import { ReturnContextProvider } from "./ReturnContext"
import { useRole } from "@/lib/useRole"
import { setImportActor } from "@/lib/importJobs"
import { ErrorPage } from "@/components/ErrorPage"
import { PageLoader } from "@/components/ui/spinner"
import { ShellFrame } from "./ShellFrame"
import { NoAccessScreen } from "./NoAccessScreen"
import { SignInRedirect } from "./SignInRedirect"
import { hasCatalogAccess } from "@/lib/exerciseRights"
import { AccessProvider, useExerciseAccess } from "./AccessContext"

export function ExercisesShell({ children }: { children: React.ReactNode }) {
  const { role, me, isLoading, error, retry } = useRole()
  useLayoutEffect(() => { setImportActor(isLoading ? null : me?.ID ?? null) }, [isLoading, me?.ID])
  const pathname = usePathname()

  if (isLoading) return <Waiting pathname={pathname} />

  // The session check failed (5xx / network): the error page with the reference, never an endless loader.
  if (error) {
    return <AccessProvider><FramedShell owner="error"><ErrorPage mode="block" status={500} error={error} onRetry={retry} /></FramedShell></AccessProvider>
  }

  // Not authenticated (401) → straight to the id sign-in with return_to, behind the loader.
  if (role === null) {
    return <SignInRedirect />
  }

  return <AccessProvider><AccessGate>{children}</AccessGate></AccessProvider>
}

// The session and the rights are read one after the other: the same frame stands through both. The lab testing page
// has no shell of its own, so it keeps the full loader.
function Waiting({ pathname }: { pathname: string }) {
  const t = useT()
  return pathname.startsWith("/test") ? <PageLoader label={t("admin.loading")} /> : <ShellFrame />
}

// First focusable element of every shell: jumps past the top bar to <main id="main">.
function SkipLink() {
  const t = useT()
  return <a className="ib-skip" href="#main">{t("exercises.shell.skipToContent")}</a>
}

function AccessGate({ children }: { children: React.ReactNode }) {
  const { access, loading, error, retry, version } = useExerciseAccess()
  const { identity } = useRole()
  // The page starts over for another account or when rights are lost.
  const owner = `${identity}:${version}`
  const pathname = usePathname()
  // The rights did not load (5xx, network): an error with a retry, not the no-access screen.
  if (error) return <FramedShell owner="error"><ErrorPage mode="block" status={500} error={error} onRetry={retry} /></FramedShell>
  if (loading || !access) return <Waiting pathname={pathname} />

  // No right about modules at all (403) → the no-access screen (do NOT loop to sign-in).
  // The bar stays, so the person can sign out or go to another site; the sidebar's sections are not theirs to open.
  if (!hasCatalogAccess(access)) return <FramedShell owner={owner} bare><NoAccessScreen /></FramedShell>

  // The lab testing page is full-screen on its own: none of the catalog chrome.
  if (pathname.startsWith("/test")) {
    return (
      <>
        <SkipLink />
        <main key={owner} id="main" tabIndex={-1} className="h-dvh overflow-hidden bg-background">{children}</main>
      </>
    )
  }

  return <FramedShell owner={owner}>{children}</FramedShell>
}

/** The catalog's frame: banners, sidebar and top bar around the page. `bare` leaves the sidebar out. */
export function FramedShell({ owner, bare, children }: { owner: string; bare?: boolean; children: React.ReactNode }) {
  return <ReturnContextProvider><CatalogLayout owner={owner} bare={bare}>{children}</CatalogLayout></ReturnContextProvider>
}

function CatalogLayout({ owner, bare, children }: { owner: string; bare?: boolean; children: React.ReactNode }) {
  useScrollMemory()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const desktop = useMediaQuery("(min-width: 768px)")
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- external viewport breakpoint
    if (desktop) setMenuOpen(false)
  }, [desktop])

  return <MyLabsProvider>
    <SkipLink />
    <div className="flex h-dvh overflow-hidden bg-background">
      {!bare && desktop && <Sidebar account />}
      {!bare && !desktop && <MobileDrawer open={menuOpen} onOpenChange={setMenuOpen} anchor={menuButton} onReturnFocus={() => menuButton.current?.focus()} />}
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--ib-surface)]">
        <SiteBanners />
        {(bare || !desktop) && <TopBar bare={bare} onMenuClick={() => setMenuOpen(true)} menuButtonRef={menuButton} />}
        <main key={owner} id="main" tabIndex={-1} className="relative flex min-h-0 flex-1 flex-col overflow-auto bg-background p-4 md:px-6 md:py-4 [&>*]:shrink-0">{children}</main>
      </div>
    </div>
  </MyLabsProvider>
}
