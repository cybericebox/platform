"use client"
import { useT } from "@/i18n/useT"
import { Suspense, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { listGroups, type Group } from "@/api/access"
import { GroupWizard } from "@/components/access/GroupWizard"
import { chosen, type FilterBag, type FilterDef } from "@ui/table/filters"
import { IndexTable } from "@ui/table/IndexTable"
import { localFacets, localPage, matchChoice, matchNumber, type LocalSpec } from "@ui/table/localList"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import { Button } from "@/components/ui/button"
import { LoadingArea } from "@/components/ui/spinner"
import { useAccess } from "@/lib/access"
import { carries, rightLabel, roleName, sortRoles } from "@/lib/accessModel"

const COLUMNS = [{ key: "name", width: 260 }, { key: "description", width: 340 }, { key: "roles", width: 320 }, { key: "members", width: 180 }] as const
const read = (bag: FilterBag) => listGroups(chosen(bag, "member"))

function Groups() {
  const t = useT()
  const router = useRouter()
  const { act, has, roles, rights } = useAccess()
  const [creating, setCreating] = useState(false)

  const names = useMemo(() => new Map(roles.map((role) => [role.Key, role])), [roles])
  const roleNames = (group: Group) => (group.Roles ?? []).map((key) => roleName(key, names.get(key)?.Name)).join(", ")
  const spec: LocalSpec<Group> = {
    search: (group) => `${group.Name} ${group.Description}`,
    sort: { name: (group) => group.Name, description: (group) => group.Description, members: (group) => group.MemberCount },
    match: {
      right: (group, cond) => matchChoice(rights.map((r) => r.Right).filter((right) => (group.Roles ?? []).some((key) => carries(names.get(key), right))), cond),
      role: (group, cond) => matchChoice(group.Roles ?? [], cond),
      members: (group, cond) => matchNumber(group.MemberCount, cond),
    },
  }
  const defs = useMemo<FilterDef[]>(() => [
    { key: "right", label: t("admin.access.groups.filter.right"), type: "choice", options: rights.map((r) => ({ value: r.Right, label: rightLabel(r.Right) })) },
    { key: "role", label: t("admin.access.grants.role"), type: "choice", options: sortRoles(roles).map((r) => ({ value: r.Key, label: roleName(r.Key, r.Name) })) },
    ...(has("users.view") ? [{ key: "member", label: t("admin.access.groups.filter.member"), type: "person" } as const] : []),
    { key: "members", label: t("admin.access.groups.memberCount"), type: "number", ops: ["gt", "lt", "eq"] },
  ], [t, rights, roles, has])
  const list = useIndexList<Group>({
    table: "admin.groups", columns: COLUMNS, identity: "name", defs, defaultSort: { key: "name", dir: "asc" }, rowId: (group) => group.ID,
    fetch: async (query) => localPage(await read(query.bag), query, spec),
  })
  const columns: ColumnDef<Group>[] = [
    { key: "name", label: t("admin.access.groups.name"), sort: "name", width: 260, text: (group) => group.Name,
      cell: (group) => <Link href={`/access/groups/detail?id=${encodeURIComponent(group.ID)}`} className="ib-table__name block truncate py-1 hover:underline" data-overflow-tip={group.Name}>{group.Name}</Link> },
    { key: "description", label: t("admin.access.groups.description"), sort: "description", width: 340, dim: true, text: (group) => group.Description, cell: (group) => group.Description ? <span data-overflow-tip={group.Description}>{group.Description}</span> : "—" },
    { key: "roles", label: t("admin.access.groups.roles"), width: 320, text: roleNames, cell: (group) => roleNames(group) ? <span data-overflow-tip={roleNames(group)}>{roleNames(group)}</span> : "—" },
    { key: "members", label: t("admin.access.groups.memberCount"), sort: "members", firstDesc: true, width: 120, text: (group) => String(group.MemberCount), cell: (group) => group.MemberCount },
  ]

  return (
    <div className="ib-index">
      <IndexTable list={list} columns={columns} identity="name" title={t("admin.nav.groups")} rowId={(group) => group.ID} rowLabel={(group) => group.Name} defs={defs}
        facets={async (def, others) => localFacets(await read(others), def, others, spec)}
        searchLabel={t("admin.access.groups.search")} emptyLabel={t("admin.access.groups.notFoundList")} emptyInitialLabel={t("admin.access.groups.empty")} errorLabel={t("admin.access.groups.loadError")}
        actionsLabel={t("admin.users.col.actions")} exportName="groups"
        actions={<Button className="shrink-0" onClick={() => act("groups.manage", () => setCreating(true))}>{t("admin.access.groups.create")}</Button>}
        emptyAction={<Button type="button" onClick={() => act("groups.manage", () => setCreating(true))}>{t("admin.access.groups.create")}</Button>} />
      {creating && <GroupWizard onClose={() => setCreating(false)} onCreated={(id) => router.push(`/access/groups/detail?id=${encodeURIComponent(id)}`)} />}
    </div>
  )
}

export function GroupsList() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Groups /></Suspense>
}
