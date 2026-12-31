"use client"

import { useEffect, useMemo, useState } from "react"
import { listGroups, type Group } from "@/api/access"
import { listEventsIndex, type EventRow } from "@/api/events/catalog"
import type { EventPart } from "@/api/notifications/broadcasts"
import { isComplete, type FilterBag, type FilterDef } from "@ui/table/filters"
import { useT } from "@/i18n/useT"
import { useAccess } from "@/lib/access"

const PARTS = ["participants", "staff"] as const
const ACTIVE_DAYS = ["7", "30", "90"]

/** The address keys of these filters, for a page that keeps its filters in the address. */
export const PEOPLE_FILTER_KEYS = ["event", "part", "group", "active"]

/** People by what they belong to: the events (and whom of them), the groups and the last sign-in. The same everywhere people are listed or chosen. byEvent: an event is chosen already. */
export function usePeopleFilters(byEvent: boolean): FilterDef[] {
  const t = useT()
  const { status, has, mine } = useAccess()
  // A sleeping right (no second factor) asks for nothing: the server would refuse.
  const seesGroups = has("groups.manage") && !mine?.All.Inactive.includes("groups.manage")
  const [events, setEvents] = useState<EventRow[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  useEffect(() => {
    if (status !== "ready") return
    let active = true
    listEventsIndex({ search: "", bag: {}, page: 1, pageSize: 100, sortBy: "updated", sortDir: "desc" }).then((page) => { if (active) setEvents(page.Items ?? []) }).catch(() => { /* the filter just has no events */ })
    if (seesGroups) listGroups().then((list) => { if (active) setGroups(list) }).catch(() => { /* the filter just has no groups */ })
    return () => { active = false }
  }, [status, seesGroups])

  return useMemo<FilterDef[]>(() => [
    { key: "event", label: t("ui.notif.broadcast.audience.event"), type: "choice", uncounted: true, ops: ["in"], options: events.map((event) => ({ value: event.ID, label: event.Name || event.Tag })) },
    ...(byEvent ? [{ key: "part", label: t("ui.notif.broadcast.audience.part"), type: "choice", uncounted: true, ops: ["in"], options: PARTS.map((part) => ({ value: part, label: t(`ui.notif.broadcast.audience.part.${part}`) })) } satisfies FilterDef] : []),
    ...(seesGroups ? [{ key: "group", label: t("ui.notif.broadcast.audience.group"), type: "choice", uncounted: true, ops: ["in"], options: groups.map((group) => ({ value: group.ID, label: group.Name })) } satisfies FilterDef] : []),
    { key: "active", label: t("ui.notif.broadcast.audience.active"), type: "choice", uncounted: true, single: true, ops: ["in"], options: ACTIVE_DAYS.map((days) => ({ value: days, label: t("ui.table.lastDays", { count: days }) })) },
  ], [t, events, groups, byEvent, seesGroups])
}

/** Whom of the event the bag asks for: both boxes are everyone. */
export function eventPart(bag: FilterBag): EventPart {
  const chosen = isComplete(bag.part) ? bag.part.v : []
  return chosen.length > 1 ? "everyone" : (chosen[0] as EventPart | undefined) ?? "participants"
}

/** Whom of the event goes with the event itself: chosen as the participants at first, gone with the last event. */
export function withEventPart(next: FilterBag): FilterBag {
  const bag = { ...next }
  if (!isComplete(bag.event)) delete bag.part
  else if (!isComplete(bag.part)) bag.part = { op: "in", v: ["participants"] }
  return bag
}
