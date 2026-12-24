"use client"

import { useT } from "@/i18n/useT"
import { Sparkles } from "lucide-react"
import { DIGEST_LOADERS, GUIDE_LOADERS, type GuidePageSlug } from "@/content/guide/registry"
import { CopyButton } from "./CopyButton"
import { GuideNav } from "./GuideNav"
import { GuidePager } from "./GuidePager"
import { GuideProse } from "./GuideProse"
import { guideTypography } from "@/lib/guideTypography"
import { useGuideText } from "./useGuideText"
import "@/styles/guide.css"

/** One guide page inside the catalog shell: the secondary nav and the article. The overview adds “Copy for LLM”. */
export function GuidePage({ slug, html, lead, llmText }: { slug: GuidePageSlug; html: string; lead: string; llmText?: string }) {
  const t = useT()
  const page = useGuideText({ html, lead }, (lang) => GUIDE_LOADERS[lang][slug](), slug)
  const digest = useGuideText(llmText, async (lang) => (llmText ? DIGEST_LOADERS[lang]() : undefined), slug)
  const overview = slug === "index"
  return <div className="frost-panel flex min-h-full min-w-0 flex-col rounded-lg p-3 sm:p-6">
    <div className="g-layout">
      <GuideNav active={slug} />
      <article className="min-w-0">
        <div className="g-head">
          <h1 className="min-w-0 break-words text-xl sm:text-2xl font-semibold text-foreground">{t(`exercises.guide.title.${slug}`)}</h1>
          {overview && digest.value && <CopyButton text={digest.value} label={t("exercises.guide.copyLlm")} icon={<Sparkles aria-hidden="true" />} />}
        </div>
        {page.value.lead && <p className="g-lead">{guideTypography(page.value.lead)}</p>}
        <GuideProse html={page.value.html} />
        {!overview && <GuidePager slug={slug} />}
      </article>
    </div>
  </div>
}
