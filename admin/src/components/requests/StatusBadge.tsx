"use client"

import { useT } from "@/i18n/useT"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import type { RequestStatus } from "@/api/resourceRequests"

const STATUS_TONE: Record<RequestStatus, BadgeTone> = { pending: "warn", approved: "ok", rejected: "danger" }

export function StatusBadge({ status }: { status: RequestStatus }) {
  const t = useT()
  return <Badge data-status={status} size="sm" tone={STATUS_TONE[status]}>{t(`admin.elevations.status.${status}`)}</Badge>
}
