"use client"

import { Flag, FlagOff } from "lucide-react"
import { cn } from "@host/utils/cn"
import { HoverTooltip } from "../controls/hover-tooltip"

export type SuitabilityMarkValue = "competition" | "not_for_events"

/**
 * What the system counted about a module: whether it fits a competition. Outlined, with a flag (crossed out when it does not fit), so it is
 * never read as a tag somebody added; the tooltip says why (hover, focus, a tap on a phone).
 */
export function SuitabilityMark({ value, label, reason }: { value: SuitabilityMarkValue; label: string; reason: string }) {
  return <HoverTooltip text={reason} tap describe>
    <span tabIndex={0} data-suitability={value}
      className={cn("relative z-10 inline-flex shrink-0 cursor-help items-center gap-1 rounded-full border border-(--ib-line) px-2 py-0.5 text-xs font-medium leading-4 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-(--ib-action)",
        value === "not_for_events" && "text-(--ib-warn)")}>
      {value === "competition" ? <Flag aria-hidden="true" className="size-3 shrink-0" /> : <FlagOff aria-hidden="true" className="size-3 shrink-0" />}
      {label}
    </span>
  </HoverTooltip>
}
