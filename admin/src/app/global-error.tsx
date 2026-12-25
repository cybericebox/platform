"use client"

import { useT } from "@/i18n/useT"
import { getLang } from "@/lib/language"
import "./globals.css"
import { useEffect } from "react"
import { installChunkRecovery } from "@/lib/chunkRecovery"
import { GeistSans } from "geist/font/sans"
import { GeistMono } from "geist/font/mono"
import { ErrorPage } from "@/components/ErrorPage"
import { AppFrame } from "@/components/shell/AppFrame"
import { FrameBoundary } from "@/components/shell/FrameBoundary"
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

  const failure = <ErrorPage mode="page" status={500} title={t("error.page.title")} text={t("error.page.body")} onRetry={() => installChunkRecovery(window).retry(error, retry)} error={error} report />

  return (
    <html lang={getLang()} data-theme={theme} className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        <title>{t("error.page.title")}</title>
      </head>
      <body className="grid-bg" suppressHydrationWarning>
        {/* the usual site frame stays around the error */}
        <FrameBoundary content={failure}>
          <AppFrame failure={failure} />
        </FrameBoundary>
      </body>
    </html>
  )
}
