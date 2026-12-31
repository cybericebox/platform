"use client"

import { useT } from "@/i18n/useT"
import { useAccess } from "@/lib/access"
import { useRole } from "@/lib/useRole"
import { BrainUsage } from "./BrainUsage"
import { SolvingData } from "./SolvingData"
import { useCallback, useState } from "react"
import { RefreshCw, Unplug } from "lucide-react"
import { checkBrain, disconnectBrain, getBrainConnection, type BrainConnection } from "@/api/brain"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { PageHeader } from "@/components/ui/page-header"
import { PageMenu } from "@/components/ui/page-menu"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { toastApiError } from "@/components/ui/toastApiError"
import { localizedError } from "@/i18n/apiError"
import { formatDateTime } from "@/lib/locale"
import { useCachedState } from "@/lib/pageCache"
import { usePolling } from "@/lib/usePolling"
import { BrainModels } from "./BrainModels"
import { BrainServer } from "./BrainServer"
import { ConnectBrain } from "./ConnectBrain"

/** The connection to Cyber Brain: one at most. Not connected, it is one button; connected, its state and the rare actions. */
export function BrainPage() {
  const t = useT()
  const { can } = useRole()
  const { has } = useAccess()
  const [data, setData] = useCachedState<BrainConnection | null>("brain", null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [checking, setChecking] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [leaveBusy, setLeaveBusy] = useState(false)
  const [leaveError, setLeaveError] = useState("")

  const load = useCallback(async () => {
    try { setData(await getBrainConnection()); setError(null) } catch (cause) { setError({ cause }) }
  }, [setData])
  const { refresh } = usePolling(load, true)

  async function check() {
    setChecking(true)
    try { setData(await checkBrain()) } catch (err) { toastApiError(err, () => void check()) } finally { setChecking(false) }
  }
  async function leave() {
    setLeaveBusy(true)
    setLeaveError("")
    try {
      await disconnectBrain()
      setData(await getBrainConnection())
      setLeaving(false)
      toast.success(t("admin.brain.disconnected"))
    } catch (err) { setLeaveError(localizedError(err)) } finally { setLeaveBusy(false) }
  }

  const on = data !== null && data.State !== "off"
  const facts: [string, string][] = !on ? [] : [
    [t("admin.brain.endpoint"), data.Endpoint],
    [t("admin.brain.tenant"), data.Tenant],
    [t("admin.brain.connectedAt"), data.ConnectedAt ? formatDateTime(data.ConnectedAt) : "—"],
    [t("admin.agents.fact.cert"), data.CertExpiresAt ? t("admin.agents.cert.until", { date: formatDateTime(data.CertExpiresAt) }) : "—"],
    [t("admin.brain.checkedAt"), data.CheckedAt ? formatDateTime(data.CheckedAt) : "—"],
  ]

  return <div className="ib-index ib-brain">
    <PageHeader title={t("admin.nav.brain")} help={t("admin.brain.help")} onTitleLine
      actions={on && <>
        <PageMenu items={[{ label: t("admin.brain.reconnect"), icon: RefreshCw, onSelect: () => setConnecting(true) }, { label: t("admin.brain.disconnect"), icon: Unplug, danger: true, onSelect: () => { setLeaveError(""); setLeaving(true) } }]} />
        <Button type="button" busy={checking} busyLabel={t("busy.checking")} onClick={() => void check()}>{t("admin.brain.check")}</Button>
      </>} />
    {!data ? error ? <LoadError className="flex-1" message={t("admin.brain.loadError")} error={error.cause} onRetry={() => void refresh(true)} /> : <LoadingArea className="flex-1" label={t("admin.loading")} />
      : !on ? <EmptyState className="flex-1" picture="brain" message={t("admin.brain.off")} action={<Button type="button" onClick={() => setConnecting(true)}>{t("admin.brain.connect")}</Button>} />
      : <div className="grid gap-3"><AnalyticsBlock title={t("admin.brain.connection")}>
        {data.State === "unreachable" && <p role="status" className="mb-4 rounded-md bg-[var(--ib-warn-bg)] p-3 text-sm text-[var(--ib-warn)]">{t(`admin.brain.error.${data.Error || "unreachable"}`)}</p>}
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          {facts.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-foreground">{value}</dd></div>)}
        </dl>
      </AnalyticsBlock>
      {data.State === "connected" && <BrainModels />}
      {(can("platform.settings.read") || has("brain.stats")) && <SolvingData canWrite={can("platform.settings.write") || has("brain.stats")} />}
      <BrainUsage />
      {data.State === "connected" && <BrainServer />}
      </div>}
    {connecting && data && <ConnectBrain current={data} onClose={() => setConnecting(false)} onDone={(next) => { setData(next); setConnecting(false); toast.success(t("admin.brain.connected")) }} />}
    <ConfirmDialog open={leaving} onCancel={() => { if (!leaveBusy) setLeaving(false) }} tone="danger" title={t("admin.brain.disconnect.title")} description={t("admin.brain.disconnect.body")}
      confirmLabel={t("admin.brain.disconnect")} busy={leaveBusy} busyLabel={t("busy.disconnecting")} error={leaveError} onConfirm={() => void leave()} />
  </div>
}
