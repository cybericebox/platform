"use client"
import { useT } from "@/i18n/useT"
import { Suspense, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { listRoles, type AccessRole } from "@/api/access"
import { RoleWizard } from "@/components/access/RoleWizard"
import type { FilterDef } from "@ui/table/filters"
import { IndexTable } from "@ui/table/IndexTable"
import { localFacets, localPage, matchChoice, matchNumber, type LocalSpec } from "@ui/table/localList"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import { Button } from "@/components/ui/button"
import { LoadingArea } from "@/components/ui/spinner"
import { useAccess } from "@/lib/access"
import { carries, rightLabel, roleName, sortRoles } from "@/lib/accessModel"

const COLUMNS = [{ key: "name", width: 320 }, { key: "kind", width: 160 }, { key: "rights", width: 120 }, { key: "people", width: 120 }, { key: "groups", width: 120 }] as const
const nameOf = (role: AccessRole) => roleName(role.Key, role.Name)

function Roles() {
  const t = useT()
  const router = useRouter()
  const { has, act, rights, reload } = useAccess()
  const [creating, setCreating] = useState(false)
  const rightsOf = (role: AccessRole) => role.Builtin ? rights.length : role.Rights.length
  const spec: LocalSpec<AccessRole> = {
    search: nameOf,
    // The usual order: by what the role acts on, the ready-made ones first.
    sort: { name: nameOf, rights: rightsOf, people: (role) => role.HoldersPeople, groups: (role) => role.HoldersGroups },
    match: {
      right: (role, cond) => matchChoice(rights.map((r) => r.Right).filter((right) => carries(role, right)), cond),
      kind: (role, cond) => matchChoice([role.Kind], cond),
      people: (role, cond) => matchNumber(role.HoldersPeople, cond),
    },
  }
  const defs = useMemo<FilterDef[]>(() => [
    { key: "right", label: t("admin.access.groups.filter.right"), type: "choice", options: rights.map((r) => ({ value: r.Right, label: rightLabel(r.Right) })) },
    { key: "kind", label: t("admin.access.roles.kind"), type: "choice", ops: ["in"], options: ["platform", "event", "module"].map((kind) => ({ value: kind, label: t(`admin.access.kind.${kind}`) })) },
    { key: "people", label: t("admin.access.roles.peopleCount"), type: "number", ops: ["gt", "lt", "eq"] },
  ], [t, rights])
  const list = useIndexList<AccessRole>({
    table: "admin.roles", columns: COLUMNS, identity: "name", defs, defaultSort: { key: "usual", dir: "asc" }, rowId: (role) => role.Key,
    fetch: async (query) => localPage(sortRoles(await listRoles()), query, spec),
  })
  const columns: ColumnDef<AccessRole>[] = [
    { key: "name", label: t("admin.access.roles.name"), sort: "name", width: 320, text: nameOf, cell: (role) => <Link href={`/access/role?key=${encodeURIComponent(role.Key)}`} className="ib-table__name block py-1 hover:underline">{nameOf(role)}</Link> },
    { key: "kind", label: t("admin.access.roles.kind"), width: 160, dim: true, text: (role) => t(`admin.access.kind.${role.Kind}`), cell: (role) => t(`admin.access.kind.${role.Kind}`) },
    { key: "rights", label: t("admin.access.tab.rights"), sort: "rights", firstDesc: true, width: 120, text: (role) => String(rightsOf(role)), cell: rightsOf },
    { key: "people", label: t("admin.access.roles.people"), sort: "people", firstDesc: true, width: 120, text: (role) => String(role.HoldersPeople), cell: (role) => role.HoldersPeople },
    { key: "groups", label: t("admin.access.roles.groups"), sort: "groups", firstDesc: true, width: 120, text: (role) => String(role.HoldersGroups), cell: (role) => role.HoldersGroups },
  ]
  return (
    <div className="ib-index">
      <IndexTable list={list} columns={columns} identity="name" title={t("admin.nav.roles")} rowId={(role) => role.Key} rowLabel={nameOf} defs={defs}
        facets={async (def, others) => localFacets(await listRoles(), def, others, spec)}
        searchLabel={t("admin.access.roles.search")} emptyLabel={t("admin.access.roles.notFoundList")} emptyInitialLabel={t(has("roles.manage") ? "admin.access.roles.empty" : "admin.access.roles.emptyReadonly")} errorLabel={t("admin.access.roles.loadError")}
        actionsLabel={t("admin.users.col.actions")} exportName="roles"
        actions={has("roles.manage") ? <Button className="shrink-0" onClick={() => act("roles.manage", () => setCreating(true))}>{t("admin.access.roles.create")}</Button> : undefined}
        emptyAction={has("roles.manage") ? <Button type="button" onClick={() => act("roles.manage", () => setCreating(true))}>{t("admin.access.roles.create")}</Button> : undefined} />
      {creating && <RoleWizard onClose={() => setCreating(false)} onCreated={(key) => { reload(); router.push(`/access/role?key=${encodeURIComponent(key)}`) }} />}
    </div>
  )
}

export function RolesList() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Roles /></Suspense>
}
