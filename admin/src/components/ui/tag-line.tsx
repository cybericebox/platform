"use client"

import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { HoverTooltip } from "@/components/ui/hover-tooltip"

export type Tag = { key: string; text: string; badge: ReactNode }

/** The state tags of a row on one line: the first one, and the number of the others with their words in the tip. */
export function TagLine({ tags }: { tags: readonly Tag[] }) {
  const [first, ...rest] = tags
  if (!first) return null
  const others = rest.map((tag) => tag.text).join(", ")
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
    {first.badge}
    {rest.length > 0 && <HoverTooltip text={others}><Badge size="sm" tone="neutral" tabIndex={0} aria-label={others}>+{rest.length}</Badge></HoverTooltip>}
  </span>
}
