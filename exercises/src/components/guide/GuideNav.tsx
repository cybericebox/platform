"use client"

import { useT } from "@/i18n/useT"
import { Fragment, useEffect, useRef } from "react"
import Link from "next/link"
import { BookOpen } from "lucide-react"
import { GUIDE_ORDER, guideHref, type GuidePageSlug } from "@/content/guide/registry"

/** The contents of the guide: “How it works”, then the numbered chapters. Under 1024px a drop-down stands in for it. */
export function GuideNav({ active }: { active: GuidePageSlug }) {
  const t = useT()
  const nav = useRef<HTMLElement>(null)
  // In a low window the active chapter is brought into view (scrolling the contents only, never the page).
  useEffect(() => {
    const list = nav.current
    const current = list?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!list || !current || list.scrollHeight <= list.clientHeight) return
    const top = current.offsetTop - list.offsetTop
    if (top < list.scrollTop || top + current.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top - (list.clientHeight - current.offsetHeight) / 2
  }, [active])

  return <nav ref={nav} className="g-nav" aria-label={t("exercises.guide.navLabel")}>
    {GUIDE_ORDER.map((slug, index) => <Fragment key={slug}>
      <Link href={guideHref(slug)} aria-current={slug === active ? "page" : undefined}>
        <span className="g-nav__n">{index === 0 ? <BookOpen aria-hidden="true" /> : index}</span>
        <span>{t(`exercises.guide.nav.${slug}`)}</span>
      </Link>
      {index === 0 && <hr aria-hidden="true" />}
    </Fragment>)}
  </nav>
}
