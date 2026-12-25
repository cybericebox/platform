"use client"

import { getFormatGuide } from "@/api/exercises/formatGuide"
import { useLang, useT } from "@/i18n/useT"
import { Sparkles } from "lucide-react"
import { GUIDE_LOADERS, type GuidePageSlug } from "@/content/guide/registry"
import { CopyButton } from "./CopyButton"
import { GuideNav } from "./GuideNav"
import { GuidePager } from "./GuidePager"
import { GuideProse } from "./GuideProse"
import { guideTypography } from "@/lib/guideTypography"
import { useGuideText } from "./useGuideText"
import "@/styles/guide.css"

/** One guide page inside the catalog shell: the secondary nav and the article. The overview adds “Copy for LLM”. */
export function GuidePage({ slug, html, lead }: { slug: GuidePageSlug; html: string; lead: string }) {
  const t = useT()
  const lang = useLang()
  const page = useGuideText({ html, lead }, (lang) => GUIDE_LOADERS[lang][slug](), slug)
  const overview = slug === "index"
  return <div className="frost-panel flex min-h-full min-w-0 flex-col rounded-lg p-3 sm:p-6">
    <div className="g-layout">
      <GuideNav active={slug} />
      <article className="min-w-0">
        <div className="g-head">
          <h1 className="min-w-0 break-words text-xl sm:text-2xl font-semibold text-foreground">{t(`exercises.guide.title.${slug}`)}</h1>
          {overview && <CopyButton text={() => getFormatGuide(lang).then((guide) => guide.Text)} label={t("exercises.guide.copyLlm")} busyLabel={t("exercises.guide.copying")} icon={<Sparkles aria-hidden="true" />} />}
        </div>
        {page.value.lead && <p className="g-lead">{guideTypography(page.value.lead)}</p>}
        <GuideProse html={page.value.html} />
        {!overview && <GuidePager slug={slug} />}
      </article>
    </div>
  </div>
}
