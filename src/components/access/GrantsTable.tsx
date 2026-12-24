"use client"
import { useT } from "@/i18n/useT"
import { useMemo, useState } from "react"
import Link from "next/link"
import { listGroupGrants, listPersonGrants, takeGrant } from "@/api/access"
import type { FilterDef } from "@/components/table/filters"
import { IndexTable } from "@/components/table/IndexTable"
import { localFacets, localPage, matchChoice, type LocalSpec } from "@/components/table/localList"
import { useIndexList, type ColumnDef } from "@/components/table/useIndexList"
import { Button, dangerIconClass } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { toast } from "@/components/ui/toast"
import { GrantRoleDialog } from "@/components/access/GrantRoleDialog"
import { errorOr } from "@/i18n/apiError"
import { useAccess } from "@/lib/access"
import { givenOnEverything, mayGive, roleName } from "@/lib/accessModel"
import { formatListDateTime } from "@/lib/locale"

export type GrantRow = {
  ID: string
  Role: string
  RoleName?: string
  EventID: string | null
  ModuleID: string | null
  ObjectName: string
  ExpiresAt: string | null
  /** Set for a role that comes through a group: it is taken from the group, not from the person. */
  GroupID?: string | null
  GroupName?: string
}

const COLUMNS = [{ key: "role", width: 260 }, { key: "object", width: 280 }, { key: "until", width: 180 }, { key: "via", width: 220 }] as const
const GROUP_COLUMNS = COLUMNS.slice(0, 3)
const kindOf = (row: GrantRow) => row.EventID ? "event" : row.ModuleID ? "module" : "platform"

/** The roles of a person or a group: what each acts on, until when, and giving and taking. The page's own button opens the giving. */
export function GrantsTable({ subject, own, adding, onAdding, onChanged }: {
  subject: { type: "user" | "group"; id: string }
  /** The signed-in person's own card or group: nobody changes their own rights. */
  own: boolean
  adding: boolean
  onAdding: (open: boolean) => void
  onChanged?: () => void
}) {
  const t = useT()
  const { has, held, rights, roles, act } = useAccess()
  const canGrant = has("roles.grant") && !own
  const person = subject.type === "user"
  const [taking, setTaking] = useState<GrantRow | null>(null)
  const [busy, setBusy] = useState(false)
  const [takeError, setTakeError] = useState<string | null>(null)

  const nameOf = (row: GrantRow) => roleName(row.Role, roles.find((r) => r.Key === row.Role)?.Name ?? row.RoleName)
  const objectOf = (row: GrantRow) => row.ObjectName || t(`admin.access.kind.${kindOf(row)}`)
  const untilOf = (row: GrantRow) => row.ExpiresAt ? formatListDateTime(row.ExpiresAt) : t("admin.access.grants.noEnd")
  const read = (): Promise<GrantRow[]> => person ? listPersonGrants(subject.id) : listGroupGrants(subject.id)
  const spec: LocalSpec<GrantRow> = {
    search: (row) => `${nameOf(row)} ${objectOf(row)} ${row.GroupName ?? ""}`,
    sort: { role: nameOf, object: objectOf, until: (row) => row.ExpiresAt ?? "9999", via: (row) => row.GroupName ?? "" },
    match: { kind: (row, cond) => matchChoice([kindOf(row)], cond) },
  }
  const defs = useMemo<FilterDef[]>(() => [{ key: "kind", label: t("admin.access.roles.kind"), type: "choice", ops: ["in"], options: ["platform", "event", "module"].map((kind) => ({ value: kind, label: t(`admin.access.kind.${kind}`) })) }], [t])
  const list = useIndexList<GrantRow>({
    table: person ? "admin.user.grants" : "admin.group.grants", scope: subject.id, columns: person ? COLUMNS : GROUP_COLUMNS, identity: "role", defs, defaultSort: { key: "role", dir: "asc" }, rowId: (row) => row.ID,
    fetch: async (query) => localPage(await read(), query, spec),
  })
  const columns: ColumnDef<GrantRow>[] = [
    { key: "role", label: t("admin.access.grants.role"), sort: "role", width: 260, cell: (row) => <span className="ib-table__name">{nameOf(row)}</span> },
    { key: "object", label: t("admin.access.grants.object"), sort: "object", width: 280, cell: (row) => row.EventID ? <Link href={`/events/detail?id=${encodeURIComponent(row.EventID)}`} className="hover:underline">{objectOf(row)}</Link> : objectOf(row) },
    { key: "until", label: t("admin.access.grants.until"), sort: "until", width: 180, dim: true, cell: (row) => row.ExpiresAt ? <time dateTime={row.ExpiresAt}>{untilOf(row)}</time> : untilOf(row) },
    { key: "via", label: t("admin.access.grants.via"), sort: "via", width: 220, cell: (row) => row.GroupID ? <Link href={`/access/groups/detail?id=${encodeURIComponent(row.GroupID)}`} className="hover:underline">{row.GroupName}</Link> : "—" },
  ]
  // Nobody takes back a role that carries more than they hold themselves.
  const takeable = (row: GrantRow) => { const role = roles.find((r) => r.Key === row.Role); return !role || mayGive(role, held, rights) }
  const changed = () => { list.reload(); onChanged?.() }

  async function take() {
    if (!taking) return
    setBusy(true)
    setTakeError(null)
    try {
      await takeGrant(taking.ID, taking.EventID, taking.ModuleID)
      toast.success(t("admin.access.grants.taken"))
      setTaking(null)
      changed()
    } catch (err) {
      setTakeError(errorOr(err, t("admin.access.saveError")))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <IndexTable bare list={list} columns={columns} identity="role" title={t("admin.access.tab.rights")} rowId={(row) => row.ID} rowLabel={nameOf} defs={defs}
      facets={async (def, others) => localFacets(await read(), def, others, spec)}
      searchLabel={t("admin.access.roles.search")} emptyLabel={t("admin.table.nothingFound")} emptyInitialLabel={t("admin.access.grants.empty")} errorLabel={t("admin.access.grants.loadError")} actionsLabel={t("admin.users.col.actions")}
      rowActions={canGrant ? (row) => !(person && row.GroupID) && takeable(row) && <Button variant="outline" size="sm" className={dangerIconClass} onClick={() => act("roles.grant", () => { setTakeError(null); setTaking(row) })}>{t("admin.access.grants.take")}</Button> : undefined} />
    {adding && <GrantRoleDialog subject={subject} roles={roles.filter((r) => givenOnEverything(r) && mayGive(r, held, rights))} onClose={() => onAdding(false)} onGiven={() => { onAdding(false); changed() }} />}
    <ConfirmDialog open={taking !== null} tone="danger" busy={busy} busyLabel={t("busy.removing")} error={takeError}
      title={taking ? t("admin.access.grants.takeTitle", { role: nameOf(taking) }) : ""} description={t("admin.access.grants.takeBody")} confirmLabel={t("admin.access.grants.take")}
      onCancel={() => { if (!busy) setTaking(null) }} onConfirm={() => void take()} />
  </>
}
