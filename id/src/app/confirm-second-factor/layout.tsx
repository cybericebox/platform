import type React from "react"
import type { Metadata } from "next"
import { t } from "@/i18n/t"

// The page is a client component, so its title lives in this segment layout.
// no-referrer: the page address carries the one-time token until the page drops it; nothing may leak it as a Referer.
export const metadata: Metadata = { title: t("meta.confirmSecondFactor"), referrer: "no-referrer" }

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
