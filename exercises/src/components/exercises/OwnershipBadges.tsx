"use client"

import { useT } from "@/i18n/useT"
import { Network } from "lucide-react"
import { HoverTooltip } from "@/components/ui/hover-tooltip"

/** Lab infrastructure marker (the exercise has devices), with a tooltip. */
export function InfrastructureIcon({ show }: { show: boolean }) {
  const t = useT()
  if (!show) return null
  const label = t("exercises.infra.tooltip")
  return (
    <HoverTooltip text={label} tap>
      <span tabIndex={0} role="img" aria-label={label} className="relative z-10 inline-flex h-5 w-5 shrink-0 cursor-help items-center justify-center rounded-sm text-primary focus-visible:outline-2 focus-visible:outline-(--ib-action)">
        <Network aria-hidden="true" className="h-4 w-4" />
      </span>
    </HoverTooltip>
  )
}
