import type { Lang } from "@/lib/language"

// The guide pages in reading order. Text lives in the content modules (uk here, English in ./en under the same names);
// titles go through t().
export const GUIDE_SLUGS = ["zavdannia", "variant", "pidzavdannia", "prapory", "stan", "pidkazky", "notatky", "infrastruktura", "prystroi", "obrazy", "testuvannia", "publikatsiia", "arkhiv", "pomylky", "rekomendatsii"] as const
export type GuideSlug = (typeof GUIDE_SLUGS)[number]
/** "index" is the overview page at /guide/. */
export type GuidePageSlug = "index" | GuideSlug
export const GUIDE_ORDER: GuidePageSlug[] = ["index", ...GUIDE_SLUGS]

export type GuideContent = { html: string; lead: string }

export function guideHref(slug: GuidePageSlug): string {
  return slug === "index" ? "/guide/" : `/guide/${slug}/`
}

/** Loads one page's content on demand: a route bundles only its own module, and the other language only after a switch. */
export const GUIDE_LOADERS: Record<Lang, Record<GuidePageSlug, () => Promise<GuideContent>>> = {
  uk: {
    index: () => import("./index"),
    zavdannia: () => import("./zavdannia"),
    variant: () => import("./variant"),
    pidzavdannia: () => import("./pidzavdannia"),
    prapory: () => import("./prapory"),
    stan: () => import("./stan"),
    pidkazky: () => import("./pidkazky"),
    notatky: () => import("./notatky"),
    infrastruktura: () => import("./infrastruktura"),
    prystroi: () => import("./prystroi"),
    obrazy: () => import("./obrazy"),
    testuvannia: () => import("./testuvannia"),
    publikatsiia: () => import("./publikatsiia"),
    arkhiv: () => import("./arkhiv"),
    pomylky: () => import("./pomylky"),
    rekomendatsii: () => import("./rekomendatsii"),
  },
  en: {
    index: () => import("./en/index"),
    zavdannia: () => import("./en/zavdannia"),
    variant: () => import("./en/variant"),
    pidzavdannia: () => import("./en/pidzavdannia"),
    prapory: () => import("./en/prapory"),
    stan: () => import("./en/stan"),
    pidkazky: () => import("./en/pidkazky"),
    notatky: () => import("./en/notatky"),
    infrastruktura: () => import("./en/infrastruktura"),
    prystroi: () => import("./en/prystroi"),
    obrazy: () => import("./en/obrazy"),
    testuvannia: () => import("./en/testuvannia"),
    publikatsiia: () => import("./en/publikatsiia"),
    arkhiv: () => import("./en/arkhiv"),
    pomylky: () => import("./en/pomylky"),
    rekomendatsii: () => import("./en/rekomendatsii"),
  },
}

/** The “Copy for LLM” digest of the overview page. */
export const DIGEST_LOADERS: Record<Lang, () => Promise<string>> = {
  uk: () => import("./llm").then((m) => m.llmDigest),
  en: () => import("./en/llm").then((m) => m.llmDigest),
}
