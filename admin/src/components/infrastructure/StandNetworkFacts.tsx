"use client"

import { useState } from "react"
import { getCurrentLabs, type CurrentLab } from "@/api/infrastructure"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { useT } from "@/i18n/useT"
import { formatBytes, monitoringUpdateDetails } from "@/lib/infrastructureMonitoring"
import { formatListDateTime, formatNumber } from "@/lib/locale"

/** What the cluster tells about the VPN and the access rules of one stand. Closed by default: it is read, and asked for, only to find a fault. */
export function StandNetworkFacts({ eventId, teamId }: { eventId: string; teamId: string }) {
  const t = useT()
  const [rows, setRows] = useState<CurrentLab[] | null>(null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)

  async function load() {
    setError(null)
    try {
      const all = await getCurrentLabs(true)
      setRows((all ?? []).filter((row) => row.EventID === eventId && row.EventTeamID === teamId))
    } catch (cause) {
      setError({ cause })
    }
  }

  const count = (value: number | null) => value === null ? "—" : formatNumber(value)
  const bytes = (value: number | null) => formatBytes(value)

  return <details className="min-w-0 border-t border-border pt-3" onToggle={(event) => { if (event.currentTarget.open) void load() }}>
    <summary className="cursor-pointer text-sm font-medium text-foreground">{t("admin.labs.network.title")}</summary>
    <div className="mt-3 space-y-4 text-sm">
      {error ? <LoadError compact message={t("admin.labs.network.error")} error={error.cause} onRetry={() => void load()} />
        : rows === null ? <LoadingArea className="min-h-24" label={t("admin.loading")} />
        : rows.length === 0 ? <p className="text-muted-foreground">{t("admin.labs.network.empty")}</p>
        : rows.map((row) => {
          const details = monitoringUpdateDetails(row.Payload)
          const vpn = details.groups[0]?.vpnRegistered
          return <section key={`${row.AgentID}:${row.LabGroupName}`} className="space-y-2">
            <p className="text-muted-foreground">{t("admin.labs.network.measured", { time: formatListDateTime(row.ObservedAt) })}{vpn === null || vpn === undefined ? "" : ` · ${t(vpn ? "admin.labs.network.vpnOn" : "admin.labs.network.vpnOff")}`}</p>
            {details.clients.length > 0 && <ul aria-label={t("admin.labs.network.clients")} className="space-y-1">
              {details.clients.map((client) => <li key={client.name} className="break-words"><span className="font-medium">{client.name}</span>{client.ip && ` · ${client.ip}`} · {t("admin.labs.network.traffic", { received: bytes(client.received), sent: bytes(client.sent) })}</li>)}
            </ul>}
            {details.rules.length > 0 && <ul aria-label={t("admin.labs.network.rules")} className="space-y-1">
              {details.rules.map((rule, index) => <li key={index} className="break-words">{rule.client} → {rule.lab}: {rule.action} · {t("admin.labs.network.packets", { packets: count(rule.packets), bytes: bytes(rule.bytes) })}</li>)}
            </ul>}
          </section>
        })}
    </div>
  </details>
}
