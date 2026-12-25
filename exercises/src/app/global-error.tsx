"use client"

import { useT } from "@/i18n/useT"
import { getLang } from "@/lib/language"
import "./globals.css"
import { useEffect } from "react"
import { installChunkRecovery } from "@/lib/chunkRecovery"
import { GeistSans } from "geist/font/sans"
import { GeistMono } from "geist/font/mono"
import { ErrorPage } from "@/components/ErrorPage"
import { Wordmark } from "@/components/brand/Wordmark"
import { AccessProvider } from "@/components/shell/AccessContext"
import { FramedShell } from "@/components/shell/ExercisesShell"
import { FrameBoundary } from "@/components/shell/FrameBoundary"
import { ServiceStatusGate } from "@/components/ServiceStatusGate"
import { ToastProvider } from "@/components/ui/toast"
import { RoleProvider } from "@/lib/useRole"
import { applyTheme, readThemeChoice, resolveTheme } from "@/lib/theme"

// Root layout failed: this replaces the whole document, so it brings its own <html>,
// global styles and the saved theme (cib_theme cookie).
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const t = useT()
  useEffect(() => {
    installChunkRecovery(window).recover(error)
    // hydration keeps a server-rendered data-theme; set the saved theme after mount
    applyTheme(readThemeChoice())
    if (process.env.NODE_ENV !== "production") console.error(error)
  }, [error])

  // React never runs inline scripts it renders on the client, so the boot script cannot
  // be reused here: the saved theme is resolved while rendering.
  const theme = typeof document === "undefined" ? undefined : resolveTheme(readThemeChoice())

  const failure = <ErrorPage mode="block" status={500} error={error} onRetry={() => installChunkRecovery(window).retry(error, retry)} />

  return (
    <html lang={getLang()} data-theme={theme} className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        <title>{t("error.page.title")}</title>
      </head>
      <body className="grid-bg" suppressHydrationWarning>
        <div data-app-root>
          <FrameBoundary fallback={
            <div className="flex min-h-dvh flex-col bg-[var(--ib-surface)]">
              <header className="ib-topbar max-md:px-4!"><Wordmark /></header>
              <main id="main" tabIndex={-1} className="flex flex-1 flex-col">{failure}</main>
            </div>
          }>
            <RoleProvider>
              <ToastProvider>
                <AccessProvider><FramedShell owner="error">{failure}</FramedShell></AccessProvider>
              </ToastProvider>
            </RoleProvider>
          </FrameBoundary>
        </div>
        <ServiceStatusGate />
      </body>
    </html>
  )
}
