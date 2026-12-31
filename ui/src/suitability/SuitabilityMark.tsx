"use client"

import { Flag, FlagOff } from "lucide-react"
import { cn } from "@host/utils/cn"
import { HoverTooltip } from "../controls/hover-tooltip"

export type SuitabilityMarkValue = "competition" | "not_for_events"

/**
 * What the system counted about a module: whether it fits a competition. Outlined, with a flag (crossed out when it does not fit), so it is
 * never read as a tag somebody added; the tooltip says why (hover, focus, a tap on a phone).
 */
export function SuitabilityMark({ value, label, reason, wordOnly = false, iconOnly = false }: { value: SuitabilityMarkValue; label: string; reason: string; /** The word and its tooltip, with no sign beside it. */ wordOnly?: boolean; /** In a table: the flag alone; the word is read out and the tooltip says it. */ iconOnly?: boolean }) {
  const Sign = value === "competition" ? Flag : FlagOff
  if (iconOnly) return <HoverTooltip text={reason} tap describe>
    <span tabIndex={0} role="img" aria-label={label} data-suitability={value}
      className={cn("relative z-10 inline-flex h-5 w-5 shrink-0 cursor-help items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-(--ib-action)", value === "not_for_events" ? "text-(--ib-warn)" : "text-primary")}>
      <Sign aria-hidden="true" className="size-4" />
    </span>
  </HoverTooltip>
  return <HoverTooltip text={reason} tap describe>
    <span tabIndex={0} data-suitability={value}
      className={cn("relative z-10 inline-flex shrink-0 cursor-help items-center gap-1 rounded-full border border-(--ib-line) px-2 py-0.5 text-xs font-medium leading-4 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-(--ib-action)",
        value === "not_for_events" && "text-(--ib-warn)")}>
      {!wordOnly && <Sign aria-hidden="true" className="size-3 shrink-0" />}
      {label}
    </span>
  </HoverTooltip>
}
