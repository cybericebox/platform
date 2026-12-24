"use client"

import { useT } from "@/i18n/useT"
import { FieldHelp } from "@/components/ui/field-help"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import type { CapacityObservation, InfrastructureAgent } from "@/api/infrastructure"
import { agentDisplayName, capacityMetrics, formatBytes, formatCpu, type CapacityMetrics } from "@/lib/infrastructureMonitoring"
import { formatListDateTime } from "@/lib/locale"

function ResourceBar({ label, requested, allocatable, format }: { label: string; requested: number | null; allocatable: number | null; format: (value: number | null) => string }) {
  const t = useT()
  const hasScale = requested !== null && allocatable !== null && allocatable > 0
  const overcommitted = hasScale && requested > allocatable
  return <div className="space-y-1.5">
    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm"><span className="font-medium text-foreground">{label}</span><span className="tabular-nums text-muted-foreground">{format(requested)} / {format(allocatable)}</span></div>
    {hasScale ? <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuenow={Math.min(requested, allocatable)} aria-valuemax={allocatable} className="h-2 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${overcommitted ? "bg-[var(--ib-warn)]" : "bg-primary"}`} style={{ width: `${Math.min(100, requested / allocatable * 100)}%` }} /></div> : <p className="text-xs text-muted-foreground">{t("admin.labs.noScale")}</p>}
    {overcommitted && <p className="text-xs text-[var(--ib-warn)]">{t("admin.labs.overcommitted")}</p>}
  </div>
}

// The cluster can still add nodes: what the existing ones give now is below the maximum the calendar plans with.
function growable(m: CapacityMetrics): boolean {
  const below = (current: number | null, max: number | null) => current !== null && (max === null || current < max)
  return below(m.currentCpuMillicores, m.capacityCpuMillicores) || below(m.currentMemoryBytes, m.capacityMemoryBytes)
}

export function CapacityPanel({ rows, agents, loadError, errorCause, onRetry }: { rows: CapacityObservation[]; agents: InfrastructureAgent[]; loadError: string; errorCause?: unknown; onRetry: () => void }) {
  const t = useT()
  return <Card id="capacity" className="scroll-mt-4">
    <CardHeader><CardTitle className="flex items-center gap-1.5 text-base">{t("admin.labs.capacity.title")}<FieldHelp text={t("admin.labs.capacity.titleHelp")} /></CardTitle></CardHeader>
    <CardContent className="space-y-5">
      {loadError ? <LoadError message={loadError} error={errorCause} compact onRetry={onRetry} /> : rows.length === 0 ? <EmptyState picture="list" message={t("admin.labs.capacity.empty")} /> : rows.map((row) => {
        const agent = agents.find((item) => item.ID === row.AgentID || item.Key === row.AgentID)
        const name = agent ? agentDisplayName(agent) : row.AgentID
        const metrics = capacityMetrics(row.Payload)
        return <section key={row.ID} className="space-y-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-semibold text-foreground">{name}</h3><time dateTime={row.ObservedAt} className="text-xs text-muted-foreground">{formatListDateTime(row.ObservedAt)}</time></div>
          {metrics ? <>
            <div className="grid gap-4 md:grid-cols-2">
              <ResourceBar label={t("admin.labs.capacity.cpuLabel", { name })} requested={metrics.reservedCpuMillicores} allocatable={metrics.capacityCpuMillicores} format={formatCpu} />
              <ResourceBar label={t("admin.labs.capacity.memoryLabel", { name })} requested={metrics.reservedMemoryBytes} allocatable={metrics.capacityMemoryBytes} format={formatBytes} />
            </div>
            {growable(metrics) && <p className="text-sm text-muted-foreground">{t("admin.labs.capacity.current", { cpu: formatCpu(metrics.currentCpuMillicores), memory: formatBytes(metrics.currentMemoryBytes) })}</p>}
          </> : <p className="text-sm text-muted-foreground">{t("admin.labs.capacity.pending")}</p>}
        </section>
      })}
    </CardContent>
  </Card>
}
