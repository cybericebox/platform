"use client"

import { useT } from "@/i18n/useT"
import type { ReactNode } from "react"
import type { LabResources } from "@/api/infrastructure"
import { formatBytes, formatCpu } from "@/lib/infrastructureMonitoring"

/** What a lab uses in one line, for a phone card; null when nothing is known, so no dash stands there. */
export function resourcesLine(resources: LabResources | undefined): string | null {
  if (!resources?.Known) return null
  const live = resources.UsageAvailable
  return [formatCpu(live ? resources.CPUMillicores : resources.RequestedCPUMillicores), formatBytes(live ? resources.MemoryBytes : resources.RequestedMemoryBytes)].join(" · ")
}

/** One resource of a lab: the live usage, else the requested amount marked as such, else a dash. */
export function ResourceCell({ resources, kind }: { resources?: LabResources; kind: "cpu" | "memory" }) {
  const t = useT()
  if (!resources?.Known) return <span className="text-muted-foreground">—</span>
  const live = resources.UsageAvailable
  const value = kind === "cpu"
    ? formatCpu(live ? resources.CPUMillicores : resources.RequestedCPUMillicores)
    : formatBytes(live ? resources.MemoryBytes : resources.RequestedMemoryBytes)
  const note: ReactNode = live ? null : <span className="ml-1 text-xs text-muted-foreground">{t("admin.labs.resources.requested")}</span>
  return <span className="whitespace-nowrap tabular-nums">{value}{note}</span>
}
