"use client"
import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { listRoles, type AccessRole } from "@/api/access"
import { TableState, TableWrap, Th } from "@/components/common/DsTable"
import { PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { useAccess } from "@/lib/access"
import { roleName, sortRoles } from "@/lib/accessModel"
import { useCachedState } from "@/lib/pageCache"

export function RolesList() {
  const t = useT()
  const router = useRouter()
  const { has, act } = useAccess()
  const [roles, setRoles] = useCachedState<AccessRole[] | null>("access:roles", null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    listRoles().then((list) => { if (active) { setRoles(list); setError(null) } }).catch((cause) => { if (active) setError({ cause }) })
    return () => { active = false }
  }, [reload, setRoles])

  const retry = useCallback(() => { setError(null); setReload((n) => n + 1) }, [])
  const state = error && !roles ? "error" : !roles ? "loading" : roles.length === 0 ? "empty" : null

  return (
    <div className="flex min-h-full min-w-0 flex-col gap-4 md:h-full md:min-h-0">
      <PageHeader title={t("admin.nav.roles")} actions={has("roles.manage") ? <Button className="h-10 shrink-0" onClick={() => act("roles.manage", () => router.push("/access/role?new=1"))}>{t("admin.access.roles.create")}</Button> : undefined} />
      <TableWrap label={t("admin.nav.roles")} rows={10} className="min-h-0">
        <table aria-label={t("admin.nav.roles")} className="ib-table ib-table--cards">
          <thead><tr><Th>{t("admin.access.roles.name")}</Th><Th>{t("admin.access.roles.kind")}</Th><Th className="ib-table__num">{t("admin.access.roles.people")}</Th><Th className="ib-table__num">{t("admin.access.roles.groups")}</Th></tr></thead>
          {state ? <TableState colSpan={4} kind={state} message={t(state === "error" ? "admin.access.roles.loadError" : has("roles.manage") ? "admin.access.roles.empty" : "admin.access.roles.emptyReadonly")} picture="table" error={error?.cause} onRetry={retry} /> : (
            <tbody>{sortRoles(roles!).map((role) => (
              <tr key={role.Key}>
                <td className="ib-table__primary"><Link href={`/access/role?key=${encodeURIComponent(role.Key)}`} className="ib-table__name block py-1 hover:underline">{roleName(role.Key, role.Name)}</Link></td>
                <td className="ib-table__dim" data-label={t("admin.access.roles.kind")}>{t(`admin.access.kind.${role.Kind}`)}</td>
                <td className="ib-table__num" data-label={t("admin.access.roles.people")}>{role.HoldersPeople}</td>
                <td className="ib-table__num" data-label={t("admin.access.roles.groups")}>{role.HoldersGroups}</td>
              </tr>
            ))}</tbody>
          )}
        </table>
      </TableWrap>
    </div>
  )
}
