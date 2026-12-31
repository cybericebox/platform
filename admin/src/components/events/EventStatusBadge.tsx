"use client"

import { useT } from "@/i18n/useT"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import type { Event, EventLifecycleStatus } from "@/api/events/catalog"

export type DisplayStatus = EventLifecycleStatus | "not_available" | "archived"

// Seven lifecycle states on five tones; the text always names the state, the tone only groups it.
const STATUS_TONE: Record<DisplayStatus, BadgeTone> = {
  not_available: "neutral",
  not_published: "warn",
  published: "info",
  started: "ok",
  finished: "neutral",
  withdrawn: "danger",
  archived: "neutral",
}

export function displayStatus(event: Event): DisplayStatus {
  return event.Status === "archived" ? "archived" : event.Status === "pending" ? "not_available" : event.LifecycleStatus ?? "not_published"
}

export function EventStatusBadge({ size = "sm", ...of }: { size?: "sm" } & ({ event: Event } | { status: DisplayStatus })) {
  const t = useT()
  const status = "status" in of ? of.status : displayStatus(of.event)
  return (
    <HoverTooltip text={t(`admin.events.lifecycle.help.${status}`)}>
      <Badge size={size} tone={STATUS_TONE[status]} tabIndex={0} aria-label={t("admin.common.labelValue", { label: t(`admin.events.lifecycle.${status}`), value: t(`admin.events.lifecycle.help.${status}`) })}>{t(`admin.events.lifecycle.${status}`)}</Badge>
    </HoverTooltip>
  )
}
