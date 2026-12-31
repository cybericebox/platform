"use client"

import { useT } from "@/i18n/useT"
import Link from "next/link"
import { Server } from "lucide-react"

import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { testLabHref } from "@/lib/exerciseRoutes"
import type { DeployListItem } from "@/api/exercises/deploy"

/** The mark of a module whose lab of mine runs: opens it. The labs are the list already loaded, nothing is asked per row. */
export function StandMark({ moduleId, labs }: { moduleId: string; labs: DeployListItem[] }) {
  const t = useT()
  const lab = labs.find((item) => item.ExerciseID === moduleId && !item.Expired)
  if (!lab) return null
  const label = t("exercises.stand.tooltip")
  return <HoverTooltip text={label}>
    <Link href={testLabHref(lab.ExerciseID, lab.DeployID)} aria-label={label} data-stand-mark
      className="relative z-10 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-(--ib-ok) focus-visible:outline-2 focus-visible:outline-(--ib-action)">
      <Server aria-hidden="true" className="h-4 w-4" />
    </Link>
  </HoverTooltip>
}
