"use client"

import { useT } from "@/i18n/useT"
import { GUIDE_LOADERS, type GuidePageSlug } from "@/content/guide/registry"
import { GuidePager } from "./GuidePager"
import { GuideProse } from "./GuideProse"
import { guideTypography } from "@/lib/guideTypography"
import { useGuideText } from "./useGuideText"

/** The text of one chapter, inside the guide block. The overview goes without a heading of its own: the page has it. */
export function GuidePage({ slug, html, lead }: { slug: GuidePageSlug; html: string; lead: string }) {
  const t = useT()
  const page = useGuideText({ html, lead }, (lang) => GUIDE_LOADERS[lang][slug](), slug)
  const overview = slug === "index"
  return <article className="g-article">
    {!overview && <h2 className="g-title">{t(`exercises.guide.title.${slug}`)}</h2>}
    {page.value.lead && <p className="g-lead">{guideTypography(page.value.lead)}</p>}
    <GuideProse html={page.value.html} />
    {!overview && <GuidePager slug={slug} />}
  </article>
}
