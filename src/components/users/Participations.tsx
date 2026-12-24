"use client"
import { useT } from "@/i18n/useT"
import Link from "next/link"
import { listParticipations, type Participation } from "@/api/users"
import { IndexTable } from "@/components/table/IndexTable"
import { localPage, type LocalSpec } from "@/components/table/localList"
import { useIndexList, type ColumnDef } from "@/components/table/useIndexList"
import { participationRoleText } from "@/lib/roles"

const COLUMNS = [{ key: "event", width: 360 }, { key: "team", width: 260 }, { key: "role", width: 180 }] as const
const eventName = (row: Participation) => row.EventName || row.EventTag
const roleText = (row: Participation) => row.Role ? participationRoleText(row.Role) : ""
const SPEC: LocalSpec<Participation> = {
  search: (row) => `${eventName(row)} ${row.TeamName ?? ""}`,
  sort: { event: eventName, team: (row) => row.TeamName ?? "", role: roleText },
}
const rowID = (row: Participation) => `${row.EventID}:${row.TeamID ?? ""}`

/** The events a person takes part in, with their team and place in it. */
export function Participations({ userID }: { userID: string }) {
  const t = useT()
  const list = useIndexList<Participation>({
    table: "admin.user.events", scope: userID, columns: COLUMNS, identity: "event", defs: [], defaultSort: { key: "event", dir: "asc" }, rowId: rowID,
    fetch: async (query) => localPage((await listParticipations(userID)) ?? [], query, SPEC),
  })
  const columns: ColumnDef<Participation>[] = [
    { key: "event", label: t("admin.userDetail.event"), sort: "event", width: 360, cell: (row) => <Link href={`/events/detail?id=${encodeURIComponent(row.EventID)}`} className="ib-table__name block py-1 hover:underline">{eventName(row)}</Link> },
    { key: "team", label: t("admin.userDetail.team"), sort: "team", width: 260, cell: (row) => row.TeamName || "—" },
    { key: "role", label: t("admin.userDetail.teamRole"), sort: "role", width: 180, dim: true, cell: (row) => roleText(row) || "—" },
  ]
  return <IndexTable bare list={list} columns={columns} identity="event" title={t("admin.userDetail.participations")} rowId={rowID} rowLabel={eventName} defs={[]}
    searchLabel={t("admin.userDetail.eventSearch")} emptyLabel={t("admin.table.nothingFound")} emptyInitialLabel={t("admin.userDetail.participationsEmpty")} errorLabel={t("admin.userDetail.participationsError")}
    actionsLabel={t("admin.users.col.actions")} />
}
