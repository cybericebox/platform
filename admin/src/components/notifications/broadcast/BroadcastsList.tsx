"use client"

import { listBroadcastsPage, type BroadcastAudience } from "@/api/notifications/broadcasts"
import { useRole } from "@/lib/useRole"
import { BroadcastsList as Page, type BroadcastsSource } from "@ui/notifications/broadcasts/BroadcastsList"
import { audienceLabel } from "./AudiencePicker"
import { formatNumber } from "@/lib/locale"

const STATUSES = ["sending", "done", "failed", "canceled"]

/** The "Broadcasts" history of the platform. */
export function BroadcastsList() {
  const source: BroadcastsSource<BroadcastAudience> = {
    table: "admin.notif.broadcasts",
    count: formatNumber,
    canSend: useRole().can("notifications.broadcast"),
    statuses: STATUSES,
    list: listBroadcastsPage,
    newHref: "/notifications/broadcasts/new",
    detailHref: (id) => `/notifications/broadcasts/detail?id=${encodeURIComponent(id)}`,
    audienceLabel,
    // Name, state, whom, when and result: what fits a 1440 screen; the rest is off until asked for.
    hidden: ["channels", "recipients", "author"],
  }
  return <Page source={source} />
}
