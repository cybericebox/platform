"use client"

import { useT } from "@/i18n/useT"

// The first tab stop: jumps over the banners and the page chrome to <main id="main">.
export function SkipLink() {
  const t = useT()
  return <a href="#main" className="skip-link">{t("common.skipToContent")}</a>
}
