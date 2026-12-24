"use client"

import { useT } from "@/i18n/useT"
import type { Broadcast } from "@/api/notifications/broadcasts"

/** Sent / failed of a broadcast; the recipients whose letter was not sent at all are counted apart, when there are any. */
export function BroadcastDelivery({ broadcast }: { broadcast: Pick<Broadcast, "SentCount" | "FailedCount" | "SkippedCount"> }) {
  const t = useT()
  return <span>
    {broadcast.SentCount} / <span className={broadcast.FailedCount > 0 ? "text-destructive" : undefined}>{broadcast.FailedCount}</span>
    {!!broadcast.SkippedCount && <span className="block text-xs text-muted-foreground">{t("admin.notif.broadcast.skipped", { count: broadcast.SkippedCount })}</span>}
  </span>
}
