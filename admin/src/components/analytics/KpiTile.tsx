"use client"

import { useT } from "@/i18n/useT"
import Link from "next/link"
import type { ReactNode } from "react"
import { TriangleAlert } from "lucide-react"
import { FieldHelp } from "@/components/ui/field-help"
import { Spinner } from "@/components/ui/spinner"
import { useMayOpen } from "@/components/shell/useMayOpen"

/**
 * One headline number: label, tabular value, optional delta / sub-line and (?) hint.
 * With `href` the whole tile links to its section. `loading` shows the crest inside
 * the tile and `empty` shows a dash; the tile keeps its size either way.
 */
export function KpiTile({ label, value, sub, delta, hint, href, loading = false, empty = false, failed = false }: {
  label: string
  value?: ReactNode
  /** Line under the value. */
  sub?: ReactNode
  /** Change against the previous period, e.g. "+12%"; tone sets the colour. */
  delta?: { text: string; tone?: "up" | "down" | "flat" }
  hint?: string
  href?: string
  loading?: boolean
  empty?: boolean
  /** The number could not be read: a small warning mark in its place, said to a reader too. */
  failed?: boolean
}) {
  const t = useT()
  const mayOpen = useMayOpen()
  // A tile leads only where the person may go; otherwise it is a number alone.
  const to = href && mayOpen(href) ? href : undefined
  const tone = delta?.tone === "up" ? "text-[var(--ib-ok)]" : delta?.tone === "down" ? "text-destructive" : "text-muted-foreground"
  const body = loading
    ? <div className="flex h-8 items-center justify-center"><Spinner size="md" label={t("admin.loading")} /></div>
    : failed
    ? <p className="flex h-8 items-center text-muted-foreground"><TriangleAlert role="img" aria-label={t("admin.platformAnalytics.table.error")} className="h-5 w-5" /></p>
    : <p className="flex h-8 items-center text-2xl font-semibold tabular-nums text-foreground">{empty || value === undefined || value === null ? "–" : value}</p>
  const tile = <div className="flex min-h-[7rem] flex-col gap-2 p-4">
    <div className="flex items-center gap-1.5 text-sm text-muted-foreground">{to
      // Stretched link: its own text is the accessible name; the tile is the click area (the hint button sits above it).
      ? <Link href={to} className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">{label}</Link>
      : <span>{label}</span>}{hint && <span className="relative z-10 inline-flex items-center"><FieldHelp text={hint} /></span>}</div>
    {body}
    <div className="mt-auto flex min-h-5 items-center gap-2 text-xs">
      {!loading && !failed && delta && <span className={`font-medium tabular-nums ${tone}`}>{delta.text}</span>}
      {!loading && !failed && sub && <span className="text-muted-foreground">{sub}</span>}
    </div>
  </div>
  if (!to) return <div className="min-w-0 rounded-lg border border-border bg-card">{tile}</div>
  return <div className="relative min-w-0 rounded-lg border border-border bg-card transition-colors hover:bg-accent">{tile}</div>
}
