"use client"
import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { createGroup, listGroups, type Group } from "@/api/access"
import { GroupDialog } from "@/components/access/GroupDialog"
import { TableState, TableWrap, Th } from "@/components/common/DsTable"
import { PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { SearchInput } from "@/components/ui/search-input"
import { useAccess } from "@/lib/access"
import { useCachedState } from "@/lib/pageCache"

export function GroupsList() {
  const t = useT()
  const router = useRouter()
  const { act } = useAccess()
  const [groups, setGroups] = useCachedState<Group[] | null>("access:groups", null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    let active = true
    listGroups(false).then((list) => { if (active) { setGroups(list); setError(null) } }).catch((cause) => { if (active) setError({ cause }) })
    return () => { active = false }
  }, [reload, setGroups])

  const [search, setSearch] = useState("")
  const needle = search.trim().toLocaleLowerCase()
  const shown = (groups ?? []).filter((group) => `${group.Name} ${group.Description}`.toLocaleLowerCase().includes(needle))
  const state = error && !groups ? "error" : !groups ? "loading" : shown.length === 0 ? "empty" : null

  return (
    <div className="ib-index">
      <PageHeader title={t("admin.nav.groups")} actions={<Button className="shrink-0" onClick={() => act("groups.manage", () => setCreating(true))}>{t("admin.access.groups.create")}</Button>} />
      <TableWrap fill label={t("admin.nav.groups")} rows={8} className="min-h-0"
        toolbar={<SearchInput value={search} onChange={setSearch} label={t("admin.access.groups.search")} />}
        footer={groups ? <span className="text-sm text-muted-foreground">{t("admin.table.totalCount", { total: shown.length })}</span> : null}>
        <table aria-label={t("admin.nav.groups")} className="ib-table ib-table--cards">
          <thead><tr><Th>{t("admin.access.groups.name")}</Th><Th>{t("admin.access.groups.description")}</Th><Th className="ib-table__num">{t("admin.access.groups.members")}</Th></tr></thead>
          {state ? <TableState colSpan={3} kind={state} message={t(state === "error" ? "admin.access.groups.loadError" : needle ? "admin.table.nothingFound" : "admin.access.groups.empty")} picture={needle ? "search" : "table"} onReset={needle ? () => setSearch("") : undefined} error={error?.cause} onRetry={() => { setError(null); setReload((n) => n + 1) }} /> : (
            <tbody>{shown.map((group) => (
              <tr key={group.ID}>
                <td className="ib-table__primary"><Link href={`/access/groups/detail?id=${encodeURIComponent(group.ID)}`} className="ib-table__name block py-1 hover:underline">{group.Name}</Link></td>
                <td className="ib-table__dim" data-label={t("admin.access.groups.description")}>{group.Description || "—"}</td>
                <td className="ib-table__num" data-label={t("admin.access.groups.members")}>{group.MemberCount}</td>
              </tr>
            ))}</tbody>
          )}
        </table>
      </TableWrap>
      {creating && <GroupDialog title={t("admin.access.groups.create")} submitLabel={t("admin.access.groups.create")} busyLabel={t("busy.creating")}
        onClose={() => setCreating(false)}
        onSubmit={async (values) => { const group = await createGroup(values); router.push(`/access/groups/detail?id=${encodeURIComponent(group.ID)}`) }} />}
    </div>
  )
}
