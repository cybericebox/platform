import type { Lang } from "@/lib/language"

// The guide pages in reading order. Text lives in the content modules (uk here, English in ./en under the same names);
// titles go through t().
export const GUIDE_SLUGS = ["module", "variant", "task", "answers", "state-check", "hints", "notes", "infrastructure", "network", "examples", "device-setup", "images", "testing", "publishing", "archive", "common-mistakes", "recommendations"] as const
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
    module: () => import("./module"),
    variant: () => import("./variant"),
    task: () => import("./task"),
    answers: () => import("./answers"),
    "state-check": () => import("./state-check"),
    hints: () => import("./hints"),
    notes: () => import("./notes"),
    infrastructure: () => import("./infrastructure"),
    network: () => import("./network"),
    examples: () => import("./examples"),
    "device-setup": () => import("./device-setup"),
    images: () => import("./images"),
    testing: () => import("./testing"),
    publishing: () => import("./publishing"),
    archive: () => import("./archive"),
    "common-mistakes": () => import("./common-mistakes"),
    recommendations: () => import("./recommendations"),
  },
  en: {
    index: () => import("./en/index"),
    module: () => import("./en/module"),
    variant: () => import("./en/variant"),
    task: () => import("./en/task"),
    answers: () => import("./en/answers"),
    "state-check": () => import("./en/state-check"),
    hints: () => import("./en/hints"),
    notes: () => import("./en/notes"),
    infrastructure: () => import("./en/infrastructure"),
    network: () => import("./en/network"),
    examples: () => import("./en/examples"),
    "device-setup": () => import("./en/device-setup"),
    images: () => import("./en/images"),
    testing: () => import("./en/testing"),
    publishing: () => import("./en/publishing"),
    archive: () => import("./en/archive"),
    "common-mistakes": () => import("./en/common-mistakes"),
    recommendations: () => import("./en/recommendations"),
  },
}
