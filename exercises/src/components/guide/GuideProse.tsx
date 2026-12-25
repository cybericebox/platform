"use client"

import { useRouter } from "next/navigation"
import { Fragment, type MouseEvent } from "react"
import { guideTypography } from "@/lib/guideTypography"
import { GuideExamples } from "./GuideExamples"
import { LabExample, useLabExamples } from "./LabExample"

/** In arkhiv.ts: where the full YAML/JSON example sits. */
export const EXAMPLES_MARKER = "<div data-guide-examples></div>"

/** A place for one laboratory example file: <div data-guide-example="name"></div>. */
const EXAMPLE_MARKER = /<div data-guide-example="([a-z-]+)"><\/div>/

/**
 * Renders a guide page body. The html comes from the trusted static content modules (src/content/guide), never from
 * users or the API. Clicks on internal /guide/ links go through the router (no full reload); the examples marker
 * is replaced by the live <GuideExamples/>.
 */
export function GuideProse({ html }: { html: string }) {
  const router = useRouter()

  function onClick(event: MouseEvent<HTMLElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const anchor = (event.target as HTMLElement).closest("a")
    const href = anchor?.getAttribute("href")
    if (!anchor || !href || !href.startsWith("/guide/") || (anchor.target && anchor.target !== "_self")) return
    event.preventDefault()
    router.push(href)
  }

  const labExamples = useLabExamples(EXAMPLE_MARKER.test(html))
  const parts = guideTypography(html).split(EXAMPLES_MARKER)
  return <>
    {parts.map((part, index) => <Fragment key={index}>
      {index > 0 && <div className="g-slot"><GuideExamples /></div>}
      {/* split with a capture group alternates text and example names */}
      {part.split(new RegExp(EXAMPLE_MARKER, "g")).map((piece, i) => i % 2 === 1
        ? <div key={i} className="g-slot"><LabExample name={piece} state={labExamples.state} onRetry={labExamples.retry} /></div>
        : piece.trim() && <div key={i} className="g-prose" onClick={onClick} dangerouslySetInnerHTML={{ __html: piece }} />)}
    </Fragment>)}
  </>
}
