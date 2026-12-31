"use client"

import { useMemo } from "react"
import { useT } from "@/i18n/useT"
import { ApiError, apiGetBlob } from "@/api/client"
import { BROADCAST_VARIABLES, broadcastDeliveriesExportPath, cancelBroadcast, getBroadcast, listBroadcastDeliveries, type Broadcast, type BroadcastAudience } from "@/api/notifications/broadcasts"
import { NotFoundBlock } from "@/components/ErrorPage"
import { EmailPreview } from "@/components/notifications/editor/EmailPreview"
import { InAppPreview } from "@/components/notifications/editor/InAppPreview"
import { statusLabelKey } from "@/lib/templateStatus"
import { formatDateTime, formatNumber } from "@/lib/locale"
import { BroadcastDetail as Page, type BroadcastDetailSource } from "@ui/notifications/broadcasts/BroadcastDetail"
import { audienceLabel } from "./AudiencePicker"
import { broadcastSample } from "./broadcastLabels"

/** One broadcast of the platform. */
export function BroadcastDetail({ id }: { id: string }) {
  const t = useT()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts come from helpers that read the language, t stands for it
  const previewValues = useMemo(() => Object.fromEntries(BROADCAST_VARIABLES.map((name) => [name, broadcastSample(name)])), [t])
  const source: BroadcastDetailSource<BroadcastAudience, Broadcast> = {
    id,
    frame: "ib-show-title",
    date: formatDateTime,
    count: formatNumber,
    listHref: "/notifications/broadcasts",
    copyHref: `/notifications/broadcasts/new?copy=${encodeURIComponent(id)}`,
    load: () => getBroadcast(id),
    cancel: () => cancelBroadcast(id),
    deliveries: (query) => listBroadcastDeliveries(id, query),
    exportCsv: async (status) => {
      const { blob, filename } = await apiGetBlob(broadcastDeliveriesExportPath(id, status))
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = filename ?? "deliveries.csv"
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    },
    deliveryStatus: (row) => ({ label: t(statusLabelKey(row.TargetStatus)), tone: row.TargetStatus === "done" ? "ok" : row.TargetStatus === "error" ? "danger" : "neutral" }),
    audienceLabel,
    missing: (error) => error instanceof ApiError && error.status === 404 ? <NotFoundBlock title={t("ui.notif.broadcast.notFound")} /> : null,
    preview: (broadcast) => (
      <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        {broadcast.Channels.includes("email") && (
          <div className="min-w-0">
            <div className="mb-2 text-sm font-semibold text-foreground">{t("ui.notif.broadcast.previewEmail")}</div>
            <EmailPreview notificationType="broadcast" subject={broadcast.Subject} preheader={broadcast.Preheader} body={broadcast.EmailBody ?? []} styling={broadcast.EmailStyling ?? {}} />
          </div>
        )}
        {broadcast.Channels.includes("in_app") && (
          <div className="min-w-0">
            <div className="mb-2 text-sm font-semibold text-foreground">{t("ui.notif.broadcast.previewInApp")}</div>
            <InAppPreview title={broadcast.InAppTitle} body={broadcast.InAppBody} link={broadcast.InAppLink} icon="bell" tone="neutral" accentColor="" surface="inbox" autoDismissMs={null} actions={[]} previewValues={previewValues} />
          </div>
        )}
      </div>
    ),
  }
  return <Page source={source} />
}
