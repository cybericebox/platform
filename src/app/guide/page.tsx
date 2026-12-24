import type { Metadata } from "next"
import { GuidePage } from "@/components/guide/GuidePage"
import { DIGEST_LOADERS, GUIDE_LOADERS } from "@/content/guide/registry"
import { t } from "@/i18n/t"
import { BUILD_LANG } from "@/lib/language"

export function generateMetadata(): Metadata {
  return { title: t("exercises.guide.title.index") }
}

export default async function Page() {
  const { html, lead } = await GUIDE_LOADERS[BUILD_LANG].index()
  const llmText = await DIGEST_LOADERS[BUILD_LANG]()
  return <GuidePage slug="index" html={html} lead={lead} llmText={llmText} />
}
