"use client"

import "./globals.css"
import { useEffect } from "react"
import { installChunkRecovery } from "@/lib/chunkRecovery"
import { GeistSans } from "geist/font/sans"
import { GeistMono } from "geist/font/mono"
import { ErrorFrame } from "@/components/ErrorFrame"
import { ErrorScreen } from "@/components/ErrorPage"
import { Wordmark } from "@/components/brand/Wordmark"
import { FrameBoundary } from "@/components/FrameBoundary"
import { QueryProvider } from "@/components/QueryProvider"
import { ServiceStatusGate } from "@/components/ServiceStatusGate"
import { ToastProvider } from "@/components/ui/toast"
import { applyTheme, readThemeChoice, resolveTheme } from "@/lib/theme"

import { getLang } from "@/lib/language"
import { useT } from "@/i18n/useT"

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

  const failure = <ErrorScreen mode="frame" onRetry={() => installChunkRecovery(window).retry(error, retry)} error={error} />

  return (
    <html lang={getLang()} data-theme={theme} className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        <title>{t("error.page.title")}</title>
      </head>
      <body suppressHydrationWarning>
        <FrameBoundary fallback={
          <div className="flex min-h-dvh flex-col">
            <header className="border-b border-line bg-surface px-4 py-2.5 sm:px-6"><Wordmark size="bar" href="/" /></header>
            {failure}
          </div>
        }>
          <QueryProvider>
            <ToastProvider>
              <ErrorFrame>{failure}</ErrorFrame>
            </ToastProvider>
          </QueryProvider>
        </FrameBoundary>
        <ServiceStatusGate />
      </body>
    </html>
  )
}
