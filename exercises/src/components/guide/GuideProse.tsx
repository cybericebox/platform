"use client"

import { useRouter } from "next/navigation"
import { Fragment, useLayoutEffect, useRef, type MouseEvent } from "react"
import { guideTypography } from "@/lib/guideTypography"
import { GuideExamples } from "./GuideExamples"
import { LabExample, useLabExamples } from "./LabExample"

/** In arkhiv.ts: where the full YAML/JSON example sits. */
export const EXAMPLES_MARKER = "<div data-guide-examples></div>"

/** A place for one laboratory example file: <div data-guide-example="name"></div>. */
const EXAMPLE_MARKER = /<div data-guide-example="([a-z-]+)"><\/div>/

/**
 * What the phone and narrow layouts need from the static html: a wide table names each cell after its column, so its
 * rows can stand as blocks; a drawing says how many characters its longest line has, so its letters can fit the width.
 */
function fitGuide(root: HTMLElement) {
  for (const table of root.querySelectorAll(".g-tablewrap table")) {
    const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent ?? "")
    if (heads.length < 3) continue
    table.closest(".g-tablewrap")?.setAttribute("data-stack", "")
    for (const row of table.querySelectorAll("tbody tr")) [...row.children].forEach((cell, index) => { if (index > 0) cell.setAttribute("data-label", heads[index] ?? "") })
  }
  for (const drawing of root.querySelectorAll<HTMLElement>("pre.g-tree")) {
    const text = drawing.textContent ?? ""
    if (!/──|══/.test(text)) continue
    drawing.classList.add("g-drawing")
    drawing.style.setProperty("--cols", String(Math.max(...text.split("\n").map((line) => line.length))))
  }
}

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

  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (body.current) fitGuide(body.current) })
  const labExamples = useLabExamples(EXAMPLE_MARKER.test(html))
  const parts = guideTypography(html).split(EXAMPLES_MARKER)
  return <div ref={body} className="g-body">
    {parts.map((part, index) => <Fragment key={index}>
      {index > 0 && <div className="g-slot"><GuideExamples /></div>}
      {/* split with a capture group alternates text and example names */}
      {part.split(new RegExp(EXAMPLE_MARKER, "g")).map((piece, i) => i % 2 === 1
        ? <div key={i} className="g-slot"><LabExample name={piece} state={labExamples.state} onRetry={labExamples.retry} /></div>
        : piece.trim() && <div key={i} className="g-prose" onClick={onClick} dangerouslySetInnerHTML={{ __html: piece }} />)}
    </Fragment>)}
  </div>
}
