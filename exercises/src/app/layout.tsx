import "./globals.css"
import { GeistSans } from "geist/font/sans"
import { GeistMono } from "geist/font/mono"
import { RoleProvider } from "@/lib/useRole"
import { ExercisesShell } from "@/components/shell/ExercisesShell"
import { OverflowTipLayer } from "@/components/ui/overflow-tip"
import { ServiceStatusGate } from "@/components/ServiceStatusGate"
import { ChunkRecovery } from "@/components/ChunkRecovery"
import { CHUNK_RECOVERY_BOOT_SCRIPT } from "@/lib/chunkRecovery"
import { THEME_BOOT_SCRIPT } from "@/lib/theme"
import { ToastProvider } from "@/components/ui/toast"
import { t } from "@/i18n/t"
import { BUILD_LANG, LANGUAGE_BOOT_SCRIPT } from "@/lib/language"
import { DocumentLanguage } from "@/components/DocumentLanguage"
import { IdentityConfirmDialog } from "@/components/auth/IdentityConfirmDialog"
import { SecondFactorNeededDialog } from "@/components/auth/SecondFactorNeededDialog"
import { FixtureGate } from "@/components/dev/FixtureGate"
import { Analytics } from "@/components/consent/Analytics"
import { labDomainsAttrs } from "@/lib/labDomains"
import { settingsAttrs } from "@/lib/settings"

// noindex also as a meta tag: static hosts (GitHub Pages) cannot send X-Robots-Tag.
export const metadata = { title: t("exercises.meta.title"), description: t("exercises.meta.description"), robots: { index: false, follow: false } }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html data-ib-panel lang={BUILD_LANG} className={`${GeistSans.variable} ${GeistMono.variable}`} data-scroll-behavior="smooth" {...settingsAttrs()} {...labDomainsAttrs()} suppressHydrationWarning>
      {/* the language script runs first: a visitor who chose the other language leaves this page before anything else of it runs */}
      <head><script dangerouslySetInnerHTML={{ __html: LANGUAGE_BOOT_SCRIPT }} /><script dangerouslySetInnerHTML={{ __html: CHUNK_RECOVERY_BOOT_SCRIPT }} /><script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} /></head>
      {/* Browser extensions can add attributes to body before React hydrates. */}
      <body className="grid-bg" suppressHydrationWarning>
        <ChunkRecovery />
        <DocumentLanguage />
        {/* dimmed and inert behind the «server unavailable» overlay */}
        <div data-app-root>
          <FixtureGate>
            <RoleProvider>
              <ToastProvider><ExercisesShell>{children}</ExercisesShell></ToastProvider>
            </RoleProvider>
          </FixtureGate>
        </div>
        <IdentityConfirmDialog />
        <SecondFactorNeededDialog />
        <ServiceStatusGate />
        <OverflowTipLayer />
        {/* the consent panel is always mounted (“Cookie settings”); GA loads only when configured */}
        <Analytics gaId={process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID} />
      </body>
    </html>
  )
}
