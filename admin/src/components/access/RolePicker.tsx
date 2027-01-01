"use client"
import { unglue } from "@ui/i18n/shortWords"
import { useT } from "@/i18n/useT"
import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { EmptyState } from "@/components/ui/empty-state"
import { SearchInput } from "@ui/table/search-input"
import { TableWrap } from "@ui/table/DsTable"
import { useAccess } from "@/lib/access"
import { givenOnEverything, mayGive, rightLabel, roleName, sortRoles } from "@/lib/accessModel"
import { HoverTooltip } from "@/components/ui/hover-tooltip"

/** Several roles to give on everything: only the ones whose every right the person holds. */
export function RolePicker({ value, onChange }: { value: readonly string[]; onChange: (keys: string[]) => void }) {
  const t = useT()
  const { roles, held, rights } = useAccess()
  const [search, setSearch] = useState("")
  const needle = search.trim().toLocaleLowerCase()
  const shown = sortRoles(roles.filter((role) => givenOnEverything(role) && mayGive(role, held, rights))).filter((role) => unglue(roleName(role.Key, role.Name)).toLocaleLowerCase().includes(needle))
  const kinds = [...new Set(shown.map((role) => role.Kind))]
  return <TableWrap fill label={t("admin.nav.roles")} toolbar={<SearchInput value={search} onChange={setSearch} label={t("admin.access.roles.search")} />}
    footer={<span className="text-sm text-muted-foreground">{t("ui.table.selection.count", { count: value.length })}</span>}>
    {shown.length === 0 ? <EmptyState className="h-full" picture="search" message={t("ui.table.nothingFound")} /> : <div className="divide-y divide-border">
      {kinds.map((kind) => <section key={kind} aria-label={t(`admin.access.scope.${kind}`)} className="px-4 py-3">
        <h3 className="mb-2 text-xs font-semibold text-muted-foreground">{t(`admin.access.scope.${kind}`)}</h3>
        <ul className="grid gap-x-8 gap-y-2 sm:grid-cols-2">{shown.filter((role) => role.Kind === kind).map((role) => <li key={role.Key} className="flex min-w-0 items-start justify-between gap-3">
          <Checkbox checked={value.includes(role.Key)} label={roleName(role.Key, role.Name)} onChange={() => onChange(value.includes(role.Key) ? value.filter((key) => key !== role.Key) : [...value, role.Key])} />
          <HoverTooltip text={role.Builtin ? t("admin.access.roles.everyRight") : role.Rights.map(rightLabel).join("\n")}>
            <span tabIndex={0} className="shrink-0 text-xs text-muted-foreground">{t("admin.access.roles.rightsCount", { count: role.Builtin ? rights.length : role.Rights.length })}</span>
          </HoverTooltip>
        </li>)}</ul>
      </section>)}
    </div>}
  </TableWrap>
}
