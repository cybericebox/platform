"use client"
import { useT } from "@/i18n/useT"
import { useMemo, useState } from "react"
import type { Broadcast, BroadcastAudience } from "@/api/notifications/broadcasts"
import { FilterBar } from "@ui/table/FilterBar"
import { isComplete, type FilterBag, type FilterDef } from "@ui/table/filters"
import { DotChoice } from "@ui/table/dot-choice"
import { t } from "@/i18n/t"
import { useAccess } from "@/lib/access"
import { roleName, sortRoles } from "@/lib/accessModel"
import { roleLabel } from "@/lib/roles"
import { eventPart, usePeopleFilters, withEventPart } from "@/components/users/peopleFilters"
import { UserPicker, type PickedUser } from "./UserPicker"

export type AudienceState = { kind: "all" | "filter" | "users"; bag: FilterBag; users: PickedUser[] }

export const EMPTY_AUDIENCE: AudienceState = { kind: "all", bag: {}, users: [] }

const valuesOf = (bag: FilterBag, key: string) => isComplete(bag[key]) ? bag[key].v : []

export function audienceToApi(state: AudienceState): BroadcastAudience {
  if (state.kind === "users") return { Kind: "users", UserIDs: state.users.map((user) => user.id) }
  if (state.kind === "all") return { Kind: "all" }
  const EventIDs = valuesOf(state.bag, "event")
  return {
    Kind: "filter", EventIDs, Roles: valuesOf(state.bag, "role"), GroupIDs: valuesOf(state.bag, "group"), ActiveDays: Number(valuesOf(state.bag, "active")[0] ?? 0),
    ...(EventIDs.length ? { EventPart: eventPart(state.bag) } : {}),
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
  put("part", audience.EventPart === "everyone" ? ["participants", "staff"] : audience.EventPart ? [audience.EventPart] : undefined)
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
  if (audience.Kind === "roles") return t("ui.notif.broadcast.audience.rolesLine", { roles: (audience.Roles ?? []).map(roleLabel).join(", ") })
  if (audience.Kind === "users") return t("ui.notif.broadcast.audience.usersLine", { count: (audience.UserIDs ?? []).length })
  if (audience.Kind === "all") return t("ui.notif.broadcast.audience.all")
  if (audience.Kind === "filter") return [
    audience.EventIDs?.length ? t("ui.notif.broadcast.audience.eventsLine", { part: t(`ui.notif.broadcast.audience.part.${audience.EventPart ?? "participants"}`), events: (audience.EventNames ?? audience.EventIDs.map((id) => id.slice(0, 8))).join(", ") }) : "",
    audience.Roles?.length ? t("ui.notif.broadcast.audience.rolesLine", { roles: audience.Roles.map((key, i) => roleName(key, audience.RoleNames?.[i])).join(", ") }) : "",
    audience.GroupIDs?.length ? t("ui.notif.broadcast.audience.groupsLine", { groups: (audience.GroupNames ?? audience.GroupIDs.map((id) => id.slice(0, 8))).join(", ") }) : "",
    audience.ActiveDays ? t("ui.notif.broadcast.audience.activeLine", { count: audience.ActiveDays }) : "",
  ].filter(Boolean).join(" · ")
  const key = `ui.notif.broadcast.audience.${audience.Kind}`
  const label = t(key)
  return label === key ? audience.Kind : label
}

/** Who gets a broadcast: everybody, who fits the filters (events, roles, groups, activity), or the people chosen by hand. */
export function AudiencePicker({ value, onChange }: { value: AudienceState; onChange: (next: AudienceState) => void }) {
  const t = useT()
  const { roles } = useAccess()
  const [pinned, setPinned] = useState<string[]>([])
  const people = usePeopleFilters(isComplete(value.bag.event))
  const defs = useMemo<FilterDef[]>(() => [...people,
    { key: "role", label: t("admin.access.grants.role"), type: "choice", ops: ["in"], options: [...sortRoles(roles).map((role) => ({ value: role.Key, label: roleName(role.Key, role.Name) })), { value: "user", label: t("ui.notif.broadcast.audience.noRole") }] },
  ], [t, people, roles])

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div role="radiogroup" aria-label={t("ui.notif.broadcast.audience.title")} className="grid gap-3 md:grid-cols-3">
        {(["all", "filter", "users"] as const).map((kind) => <div key={kind} className="flex rounded-lg border border-border bg-card p-2 has-[:checked]:border-[var(--ib-action)]">
          <DotChoice name="audience-kind" checked={value.kind === kind} onPick={() => onChange({ ...value, kind })} label={<>
            <span className="block font-medium text-foreground">{t(`ui.notif.broadcast.audience.${kind}`)}</span>
            <span className="block text-muted-foreground">{t(`admin.notif.broadcast.audienceHint.${kind}`)}</span>
          </>} />
        </div>)}
      </div>
      {value.kind === "filter" && <div className="rounded-lg border border-border bg-card p-3"><FilterBar defs={defs} bag={value.bag} onChange={(bag) => onChange({ ...value, bag: withEventPart(bag) })} pinned={pinned} onPinned={setPinned} /></div>}
      {value.kind === "users" && <UserPicker value={value.users} onChange={(users) => onChange({ ...value, users })} />}
    </div>
  )
}
