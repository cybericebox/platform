import type { Metadata } from "next"
import "./globals.css"
import { QueryProvider } from "@/components/QueryProvider"
import { ServiceStatusGate } from "@/components/ServiceStatusGate"
import { Analytics } from "@/components/Analytics"
import { GeistSans } from "geist/font/sans"
import { GeistMono } from "geist/font/mono"
import { ChunkRecovery } from "@/components/ChunkRecovery"
import { CHUNK_RECOVERY_BOOT_SCRIPT } from "@/lib/chunkRecovery"
import { THEME_BOOT_SCRIPT } from "@/lib/theme"
import { BUILD_LANG, LANGUAGE_BOOT_SCRIPT } from "@/lib/language"
import { SkipLink } from "@/components/SkipLink"
import { DocumentLanguage } from "@/components/DocumentLanguage"
import { ToastProvider } from "@/components/ui/toast"
import { OverflowTipLayer } from "@/components/ui/overflow-tip"
import { IdentityConfirmDialog } from "@/components/auth/IdentityConfirmDialog"
import { SiteBanners } from "@/components/SiteBanners"
import { t } from "@/i18n/t"
import { settingsAttrs } from "@/lib/settings"

export const metadata: Metadata = {
  title: { default: t("meta.defaultTitle"), template: t("meta.titleTemplate") },
  description: t("meta.description"),
  // noindex also as a meta tag: static hosts (GitHub Pages) cannot send X-Robots-Tag.
  robots: { index: false, follow: false },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    // data-theme is set by the boot script before hydration — hence suppressHydrationWarning.
    <html lang={BUILD_LANG} className={`${GeistSans.variable} ${GeistMono.variable}`} {...settingsAttrs()} suppressHydrationWarning>
      <head>
        {/* first: a visitor who chose the other language leaves this page before anything else of it runs */}
        {/* eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml */}
        <script dangerouslySetInnerHTML={{ __html: LANGUAGE_BOOT_SCRIPT }} />
        {/* eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml */}
        <script dangerouslySetInnerHTML={{ __html: CHUNK_RECOVERY_BOOT_SCRIPT }} />
        {/* static constant, no user input — runs before paint to avoid a light flash */}
        {/* eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      {/* browser extensions put attributes of their own on the body; only the body is excused, not what is inside it */}
      <body suppressHydrationWarning>
        <ChunkRecovery />
        <SkipLink />
        <DocumentLanguage />
        {/* site banners sit at the very top, above the split auth layout */}
        <SiteBanners />
        <QueryProvider><ToastProvider>{children}</ToastProvider></QueryProvider>
        {/* "Confirm it is you": opens over any page when the backend asks for it (lib/identityConfirm) */}
        <IdentityConfirmDialog />
        <ServiceStatusGate />
        <OverflowTipLayer />
        {/* the consent panel is always mounted ("Cookie settings"); GA loads only when configured */}
        <Analytics gaId={process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID} />
      </body>
    </html>
  )
}
