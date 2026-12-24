"use client"
import { useT } from "@/i18n/useT"
import { useEffect, useMemo, useState } from "react"
import { listGroups, type Group } from "@/api/access"
import { listEventsIndex, type EventRow } from "@/api/events/catalog"
import type { Broadcast, BroadcastAudience, EventPart } from "@/api/notifications/broadcasts"
import { FilterBar } from "@/components/table/FilterBar"
import { isComplete, type FilterBag, type FilterDef } from "@/components/table/filters"
import { Segmented } from "@/components/ui/segmented"
import { t } from "@/i18n/t"
import { useAccess } from "@/lib/access"
import { roleName, sortRoles } from "@/lib/accessModel"
import { roleLabel } from "@/lib/roles"
import { UserPicker, type PickedUser } from "./UserPicker"

export type AudienceState = { kind: "all" | "filter" | "users"; bag: FilterBag; users: PickedUser[] }

export const EMPTY_AUDIENCE: AudienceState = { kind: "all", bag: {}, users: [] }
const PARTS: EventPart[] = ["participants", "staff", "everyone"]
const ACTIVE_DAYS = ["7", "30", "90"]

const valuesOf = (bag: FilterBag, key: string) => isComplete(bag[key]) ? bag[key].v : []

export function audienceToApi(state: AudienceState): BroadcastAudience {
  if (state.kind === "users") return { Kind: "users", UserIDs: state.users.map((user) => user.id) }
  if (state.kind === "all") return { Kind: "all" }
  const EventIDs = valuesOf(state.bag, "event")
  return {
    Kind: "filter", EventIDs, Roles: valuesOf(state.bag, "role"), GroupIDs: valuesOf(state.bag, "group"), ActiveDays: Number(valuesOf(state.bag, "active")[0] ?? 0),
    ...(EventIDs.length ? { EventPart: (valuesOf(state.bag, "part")[0] ?? "participants") as EventPart } : {}),
  }
}

/** A stored audience as the picker's state (a copied broadcast); chosen users show by their id until the picker names them. */
export function audienceFromBroadcast(source: Broadcast): AudienceState {
  const audience = source.Audience
  if (audience.Kind === "users") return { kind: "users", bag: {}, users: (audience.UserIDs ?? []).map((id) => ({ id, name: id.slice(0, 8), email: "" })) }
  if (audience.Kind !== "filter" && audience.Kind !== "roles") return EMPTY_AUDIENCE
  const bag: FilterBag = {}
  const put = (key: string, v: string[] | undefined) => { if (v?.length) bag[key] = { op: "in", v } }
  put("event", audience.EventIDs)
  put("part", audience.EventPart ? [audience.EventPart] : undefined)
  put("role", audience.Roles)
  put("group", audience.GroupIDs)
  put("active", audience.ActiveDays ? [String(audience.ActiveDays)] : undefined)
  return { kind: "filter", bag, users: [] }
}

// An audience with nothing chosen is incomplete: no count is requested for it. Whom of an event alone narrows nothing.
export function audienceComplete(state: AudienceState): boolean {
  if (state.kind === "filter") return ["event", "role", "group", "active"].some((key) => valuesOf(state.bag, key).length > 0)
  if (state.kind === "users") return state.users.length > 0
  return true
}

/** Human label of a stored audience (history list and details). */
export function audienceLabel(audience: BroadcastAudience): string {
  if (audience.Kind === "roles") return t("admin.notif.broadcast.audience.rolesLine", { roles: (audience.Roles ?? []).map(roleLabel).join(", ") })
  if (audience.Kind === "users") return t("admin.notif.broadcast.audience.usersLine", { count: (audience.UserIDs ?? []).length })
  if (audience.Kind === "all") return t("admin.notif.broadcast.audience.all")
  if (audience.Kind === "filter") return [
    audience.EventIDs?.length ? t("admin.notif.broadcast.audience.eventsLine", { part: t(`admin.notif.broadcast.audience.part.${audience.EventPart ?? "participants"}`), events: (audience.EventNames ?? audience.EventIDs.map((id) => id.slice(0, 8))).join(", ") }) : "",
    audience.Roles?.length ? t("admin.notif.broadcast.audience.rolesLine", { roles: audience.Roles.map((key, i) => roleName(key, audience.RoleNames?.[i])).join(", ") }) : "",
    audience.GroupIDs?.length ? t("admin.notif.broadcast.audience.groupsLine", { groups: (audience.GroupNames ?? audience.GroupIDs.map((id) => id.slice(0, 8))).join(", ") }) : "",
    audience.ActiveDays ? t("admin.notif.broadcast.audience.activeLine", { count: audience.ActiveDays }) : "",
  ].filter(Boolean).join(" · ")
  const key = `admin.notif.broadcast.audience.${audience.Kind}`
  const label = t(key)
  return label === key ? audience.Kind : label
}

/** Who gets a broadcast: everybody, who fits the filters (events, roles, groups, activity), or the people chosen by hand. */
export function AudiencePicker({ value, onChange }: { value: AudienceState; onChange: (next: AudienceState) => void }) {
  const t = useT()
  const { has, roles } = useAccess()
  const seesGroups = has("groups.manage")
  const [events, setEvents] = useState<EventRow[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [pinned, setPinned] = useState<string[]>([])
  useEffect(() => {
    let active = true
    listEventsIndex({ search: "", bag: {}, page: 1, pageSize: 100, sortBy: "updated", sortDir: "desc" }).then((page) => { if (active) setEvents(page.Items ?? []) }).catch(() => { /* the filter just has no events */ })
    if (seesGroups) listGroups().then((list) => { if (active) setGroups(list) }).catch(() => { /* the filter just has no groups */ })
    return () => { active = false }
  }, [seesGroups])

  const byEvent = valuesOf(value.bag, "event").length > 0
  const defs = useMemo<FilterDef[]>(() => [
    { key: "event", label: t("admin.notif.broadcast.audience.event"), type: "choice", ops: ["in"], options: events.map((event) => ({ value: event.ID, label: event.Name || event.Tag })) },
    ...(byEvent ? [{ key: "part", label: t("admin.notif.broadcast.audience.part"), type: "choice", single: true, ops: ["in"], options: PARTS.map((part) => ({ value: part, label: t(`admin.notif.broadcast.audience.part.${part}`) })) } as FilterDef] : []),
    { key: "role", label: t("admin.access.grants.role"), type: "choice", ops: ["in"], options: [...sortRoles(roles).map((role) => ({ value: role.Key, label: roleName(role.Key, role.Name) })), { value: "user", label: t("admin.notif.broadcast.audience.noRole") }] },
    ...(seesGroups ? [{ key: "group", label: t("admin.notif.broadcast.audience.group"), type: "choice", ops: ["in"], options: groups.map((group) => ({ value: group.ID, label: group.Name })) } as FilterDef] : []),
    { key: "active", label: t("admin.notif.broadcast.audience.active"), type: "choice", single: true, ops: ["in"], options: ACTIVE_DAYS.map((days) => ({ value: days, label: t("admin.table.lastDays", { count: days }) })) },
  ], [t, events, groups, roles, byEvent, seesGroups])
  // Whom of the event goes with the event itself: chosen as the participants at first, gone with the last event.
  function setBag(next: FilterBag) {
    const bag = { ...next }
    if (!isComplete(bag.event)) delete bag.part
    else if (!isComplete(bag.part)) bag.part = { op: "in", v: ["participants"] }
    onChange({ ...value, bag })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <Segmented<AudienceState["kind"]> label={t("admin.notif.broadcast.audience.title")} value={value.kind} onChange={(kind) => onChange({ ...value, kind })} className="self-start"
        options={(["all", "filter", "users"] as const).map((kind) => ({ value: kind, label: t(`admin.notif.broadcast.audience.${kind}`) }))} />
      {value.kind === "filter" && <div className="rounded-lg border border-border bg-card p-3"><FilterBar defs={defs} bag={value.bag} onChange={setBag} pinned={pinned} onPinned={setPinned} /></div>}
      {value.kind === "users" && <UserPicker fill value={value.users} onChange={(users) => onChange({ ...value, users })} />}
    </div>
  )
}
