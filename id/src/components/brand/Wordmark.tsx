"use client"

import * as React from "react"
import Link from "next/link"
import { Logo } from "./Logo"
import { BRAND_HEAD, BRAND_TAIL } from "@/i18n/brand"

import { useT } from "@/i18n/useT"

// Brand lockup — the old crest logo plus the «Cyber ICE Box» wordmark (ICE in crest ice blue). Links to NEXT_PUBLIC_MAIN_SITE_URL when that is
// set and to `/` of this site when it is not (two anchors, one hidden by src/styles/cfg.css); pass href={null} to render a non-linking lockup.
export function Wordmark({
  className,
  withMark = true,
  size = "md",
  href,
}: {
  className?: string
  withMark?: boolean
  /** "bar" is the lockup of the top bar, sized as on the landing: a 36 px crest, 16 px name, 12 px gap. */
  size?: "sm" | "md" | "lg" | "bar"
  /** Link target; by default the main site if one is set, else `/`. Pass `null` for no link. */
  href?: string | null
}) {
  const t = useT()
  const bar = size === "bar"
  const text =
    size === "lg" ? "text-2xl" : size === "sm" ? "text-base" : bar ? "text-base leading-tight" : "text-lg"
  const mark = size === "lg" ? 40 : size === "sm" ? 24 : 30
  const lockup = (
    <span className={`inline-flex items-center ${bar ? "gap-3 font-[650] tracking-[-0.015em]" : "gap-2 font-semibold tracking-tight"} ${text} ${className ?? ""}`}>
      {withMark && <Logo size={bar ? 36 : mark} className={bar ? "h-9 w-9" : undefined} href={null} alt="" />}
      <span className="whitespace-nowrap text-ink">
        {BRAND_HEAD}<span className="text-ice">ICE</span>{BRAND_TAIL}
      </span>
    </span>
  )
  if (href === null) return lockup
  if (href !== undefined) return <a href={href} aria-label={t("meta.brand")} className="inline-flex no-underline">{lockup}</a>
  return (
    <>
      <a className="cfg-main-only inline-flex no-underline" href={process.env.NEXT_PUBLIC_MAIN_SITE_URL} aria-label={t("meta.brand")}>{lockup}</a>
      <Link className="cfg-main-off inline-flex no-underline" href="/" prefetch={false} aria-label={t("meta.brand")}>{lockup}</Link>
    </>
  )
}
