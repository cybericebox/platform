"use client"

import { getFormatGuide } from "@/api/exercises/formatGuide"
import { useLang, useT } from "@/i18n/useT"
import { usePathname, useRouter } from "next/navigation"
import { useLayoutEffect, useRef, type ReactNode } from "react"
import { Sparkles } from "lucide-react"
import { SelectMenu } from "@ui/controls/select-menu"
import { PageHeader } from "@/components/ui/page-header"
import { GUIDE_ORDER, guideHref, type GuidePageSlug } from "@/content/guide/registry"
import { CopyButton } from "./CopyButton"
import { GuideNav } from "./GuideNav"
import "@/styles/guide.css"

/** Where each chapter was left: coming back to it shows the same place. */
const places = new Map<GuidePageSlug, number>()

const slugOf = (pathname: string): GuidePageSlug => GUIDE_ORDER.find((slug) => pathname.split("/")[2] === slug) ?? "index"

/**
 * The guide: the page header and one block under it. From 1024px the block fills the window, the contents stand still at
 * the left and the text scrolls at the right; on a phone the contents are a list to choose from and the page scrolls.
 * It is the layout of every chapter, so moving between them rebuilds only the text.
 */
export function GuideShell({ children }: { children: ReactNode }) {
  const t = useT()
  const lang = useLang()
  const router = useRouter()
  const slug = slugOf(usePathname())
  const text = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // A link to a section of the chapter keeps its own place.
    if (text.current && !window.location.hash) text.current.scrollTop = places.get(slug) ?? 0
  }, [slug])

  return <div className="g-page">
    {/* not a plain string: the tab keeps the chapter's own title */}
    <PageHeader title={<>{t("exercises.nav.guide")}</>} onTitleLine="always"
      actions={<CopyButton text={() => getFormatGuide(lang).then((guide) => guide.Text)} label={t("exercises.guide.copyLlm")} busyLabel={t("exercises.guide.copying")} icon={<Sparkles aria-hidden="true" />} />} />
    <div className="g-block frost-panel">
      <GuideNav active={slug} />
      <div className="g-pick">
        <SelectMenu value={slug} ariaLabel={t("exercises.guide.navLabel")} className="w-full" onChange={(next) => router.push(guideHref(next as GuidePageSlug))}
          options={GUIDE_ORDER.map((one) => ({ value: one, label: t(`exercises.guide.nav.${one}`) }))} />
      </div>
      <div ref={text} className="g-scroll" role="region" tabIndex={0} aria-label={t("exercises.guide.textLabel")} onScroll={(event) => places.set(slug, event.currentTarget.scrollTop)}>
        {children}
      </div>
    </div>
  </div>
}
