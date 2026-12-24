"use client"
import { useT } from "@/i18n/useT"
import { useMemo, useState } from "react"
import Link from "next/link"
import { listParticipations, type Participation } from "@/api/users"
import { IndexTable } from "@/components/table/IndexTable"
import type { FilterDef } from "@/components/table/filters"
import { localFacets, localPage, matchChoice, type LocalSpec } from "@/components/table/localList"
import { useIndexList, type ColumnDef } from "@/components/table/useIndexList"
import { getLocale } from "@/lib/language"
import { participationRoleText } from "@/lib/roles"

const COLUMNS = [{ key: "event", width: 360 }, { key: "team", width: 260 }, { key: "role", width: 180 }] as const
const eventName = (row: Participation) => row.EventName || row.EventTag
const roleText = (row: Participation) => row.Role ? participationRoleText(row.Role) : ""
const SPEC: LocalSpec<Participation> = {
  search: (row) => `${eventName(row)} ${row.TeamName ?? ""}`,
  sort: { event: eventName, team: (row) => row.TeamName ?? "", role: roleText },
  match: {
    event: (row, cond) => matchChoice([row.EventID], cond),
    team: (row, cond) => matchChoice(row.TeamID ? [row.TeamID] : [], cond),
    role: (row, cond) => matchChoice(row.Role ? [row.Role] : [], cond),
  },
}
/** The values the rows have, each once, by name. */
const options = (rows: Participation[], value: (row: Participation) => string | undefined, label: (row: Participation) => string) =>
  [...new Map(rows.flatMap((row): [string, string][] => { const key = value(row); return key ? [[key, label(row)]] : [] }))].map(([key, name]) => ({ value: key, label: name })).sort((a, b) => a.label.localeCompare(b.label, getLocale()))
const rowID = (row: Participation) => `${row.EventID}:${row.TeamID ?? ""}`

/** The events a person takes part in, with their team and place in it. */
export function Participations({ userID }: { userID: string }) {
  const t = useT()
  const [all, setAll] = useState<Participation[]>([])
  const defs = useMemo<FilterDef[]>(() => [
    { key: "event", label: t("admin.userDetail.event"), type: "choice", ops: ["in", "not_in"], options: options(all, (row) => row.EventID, eventName) },
    { key: "team", label: t("admin.userDetail.team"), type: "choice", options: options(all, (row) => row.TeamID, (row) => row.TeamName ?? "") },
    { key: "role", label: t("admin.userDetail.teamRole"), type: "choice", ops: ["in"], options: options(all, (row) => row.Role, roleText) },
  ], [t, all])
  const load = async () => (await listParticipations(userID)) ?? []
  const list = useIndexList<Participation>({
    table: "admin.user.events", scope: userID, columns: COLUMNS, identity: "event", defs, defaultSort: { key: "event", dir: "asc" }, rowId: rowID,
    fetch: async (query) => { const rows = await load(); setAll(rows); return localPage(rows, query, SPEC) },
  })
  const columns: ColumnDef<Participation>[] = [
    { key: "event", label: t("admin.userDetail.event"), sort: "event", width: 360, cell: (row) => <Link href={`/events/detail?id=${encodeURIComponent(row.EventID)}`} className="ib-table__name block py-1 hover:underline">{eventName(row)}</Link> },
    { key: "team", label: t("admin.userDetail.team"), sort: "team", width: 260, cell: (row) => row.TeamName || "—" },
    { key: "role", label: t("admin.userDetail.teamRole"), sort: "role", width: 180, dim: true, cell: (row) => roleText(row) || "—" },
  ]
  return <IndexTable bare list={list} columns={columns} identity="event" title={t("admin.userDetail.participations")} rowId={rowID} rowLabel={eventName} defs={defs} facets={async (def, others) => localFacets(await load(), def, others, SPEC)}
    searchLabel={t("admin.userDetail.eventSearch")} emptyLabel={t("admin.table.nothingFound")} emptyInitialLabel={t("admin.userDetail.participationsEmpty")} errorLabel={t("admin.userDetail.participationsError")}
    actionsLabel={t("admin.users.col.actions")} />
}
