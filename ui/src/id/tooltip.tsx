"use client"

import * as React from "react"
import { HoverTooltip } from "@ui/controls/hover-tooltip"

// The shared tooltip as the ID pages call it: the trigger is always described by its hint. help marks a «?» button,
// whose tap or click toggles the hint.
export function Tooltip({ content, side = "top", help = false, off = false, className, children }: {
  content: string
  side?: "top" | "bottom"
  help?: boolean
  off?: boolean
  className?: string
  children: React.ReactElement
}) {
  return (
    <HoverTooltip text={content} side={side} help={help} focusHelp={help} off={off} describe="always" className={className}>
      {children}
    </HoverTooltip>
  )
}
