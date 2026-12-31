"use client"

import type { Agent } from "@/api/agents"
import type { CapacityObservation } from "@/api/infrastructure"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { useT } from "@/i18n/useT"
import { capacityMetrics, formatBytes, formatCpu } from "@/lib/infrastructureMonitoring"
import { formatListDateTime, formatNumber } from "@/lib/locale"

export type Resource = "cpu" | "memory"

/** What the labs reserve in a cluster, and what it gives: the last measurement, else the capacity the last check told. */
export function resourceOf(agent: Agent, observation: CapacityObservation | undefined, resource: Resource) {
  const metrics = observation ? capacityMetrics(observation.Payload) : null
  const told = agent.Capacity.SeenAt ? (resource === "cpu" ? agent.Capacity.CPUMillicores : agent.Capacity.MemoryBytes) : undefined
  return {
    used: metrics ? (resource === "cpu" ? metrics.reservedCpuMillicores : metrics.reservedMemoryBytes) : null,
    // null: no limit; undefined: not known.
    total: metrics ? (resource === "cpu" ? metrics.capacityCpuMillicores : metrics.capacityMemoryBytes) : told,
    current: metrics ? (resource === "cpu" ? metrics.currentCpuMillicores : metrics.currentMemoryBytes) : null,
    at: metrics ? observation!.ObservedAt : agent.Capacity.SeenAt,
  }
}

const SCALE: Record<Resource, number> = { cpu: 1000, memory: 1024 ** 3 }

/** «12 / 48» and a thin bar; when it was measured is in the tip. */
export function CapacityCell({ agent, observation, resource }: { agent: Agent; observation: CapacityObservation | undefined; resource: Resource }) {
  const t = useT()
  const { used, total, current, at } = resourceOf(agent, observation, resource)
  if (total === undefined && used === null) return <>—</>
  const number = (value: number) => formatNumber(value / SCALE[resource], { maximumFractionDigits: resource === "cpu" ? 2 : 1 })
  const whole = total === undefined ? "—" : total === null ? t("admin.agents.capacity.unlimited") : number(total)
  const unit = resource === "memory" && total ? ` ${t("admin.agents.capacity.gib")}` : ""
  const text = used === null ? `— / ${whole}${unit}` : `${number(used)} / ${whole}${unit}`
  const scale = used !== null && typeof total === "number" && total > 0 ? { used, total } : null
  const over = scale !== null && scale.used > scale.total
  const format = resource === "cpu" ? formatCpu : formatBytes
  const tip = [
    at ? t("admin.agents.capacity.measured", { time: formatListDateTime(at) }) : "",
    over ? t("admin.labs.overcommitted") : "",
    current !== null && (total === null || (total !== undefined && current < total)) ? t("admin.agents.capacity.now", { amount: format(current) }) : "",
  ].filter(Boolean).join("\n")
  const label = t(resource === "cpu" ? "admin.agents.capacity.cpuOf" : "admin.agents.capacity.memoryOf", { name: agent.Name })
  const cell = <span tabIndex={0} className="block min-w-0 tabular-nums">
    <span className={over ? "text-[var(--ib-warn)]" : undefined}>{text}</span>
    <span className="mt-1 block h-1 max-w-28 overflow-hidden rounded-full bg-muted">
      {scale && <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuenow={Math.min(scale.used, scale.total)} aria-valuemax={scale.total}
        className={`block h-full rounded-full ${over ? "bg-[var(--ib-warn)]" : "bg-primary"}`} style={{ width: `${Math.min(100, scale.used / scale.total * 100)}%` }} />}
    </span>
  </span>
  return tip ? <HoverTooltip text={tip}>{cell}</HoverTooltip> : cell
}
