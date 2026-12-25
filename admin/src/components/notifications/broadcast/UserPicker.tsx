"use client"
import { useT } from "@/i18n/useT"
import { useEffect, useMemo, useState } from "react"
import { X } from "lucide-react"
import { listUsers, type UserQuery } from "@/api/users"
import { TableWrap } from "@/components/common/DsTable"
import { FilterBar } from "@/components/table/FilterBar"
import { activeCount, isComplete, type FilterBag, type FilterDef } from "@/components/table/filters"
import { ResetFilters } from "@/components/table/ResetFilters"
import { Checkbox } from "@/components/ui/checkbox"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { SearchInput } from "@/components/ui/search-input"
import { TablePagination } from "@/components/ui/table-pagination"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { usePeopleFilters, withEventPart } from "@/components/users/peopleFilters"
import { PersonRow } from "@/components/users/PersonRow"
import { useAccess } from "@/lib/access"
import { roleName } from "@/lib/accessModel"
import { roleLabel } from "@/lib/roles"

export type PickedUser = { id: string; name: string; email: string }
type UserRow = { ID: string; FirstName: string; LastName: string; Email: string; Picture?: string }

function displayName(user: UserRow): string {
  return `${user.FirstName ?? ""} ${user.LastName ?? ""}`.trim() || user.Email
}

/** The people of the platform to choose from, with the search, the filters and the pages of a full table. Who is chosen stays above while the list changes. */
export function UserPicker({ value, onChange, selection = "user", maxSelected, showSelected = true, fill }: {
  value: PickedUser[]; onChange: (users: PickedUser[]) => void;
  selection?: "user" | "email"; maxSelected?: number; showSelected?: boolean;
  /** Takes the height of the block it stands in (a step of a wizard). */
  fill?: boolean;
}) {
  const t = useT()
  const [search, setSearch] = useState("")
  const [query, setQuery] = useState("")
  const { status, roles } = useAccess()
  const [bag, setBag] = useState<FilterBag>({})
  const [pinned, setPinned] = useState<string[]>([])
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const people = usePeopleFilters(isComplete(bag.event))
  const defs = useMemo<FilterDef[]>(() => status !== "ready" ? [] : [...people,
    { key: "role", label: t("admin.access.grants.role"), type: "choice", ops: ["in"], options: ["user", ...roles.filter((role) => role.Kind === "platform").map((role) => role.Key)].map((key) => ({ value: key, label: key === "user" ? roleLabel(key) : roleName(key, roles.find((role) => role.Key === key)?.Name) })) },
  ], [t, status, roles, people])
  const [{ rows, total }, setList] = useState<{ rows: UserRow[]; total: number }>({ rows: [], total: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const next = search.trim()
    if (next === query) return
    const timer = setTimeout(() => { setQuery(next); setPage(1) }, 300)
    return () => clearTimeout(timer)
  }, [search, query])

  const request = JSON.stringify({ search: query, bag, page, pageSize, sortBy: "created", sortDir: "desc" } satisfies UserQuery)
  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) { setLoading(true); setError(null) } })
    listUsers(JSON.parse(request) as UserQuery)
      .then((found) => { if (active) setList({ rows: found.Items ?? [], total: found.Total ?? 0 }) })
      .catch((cause) => { if (active) setError({ cause }) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [request, reload])

  const narrowed = activeCount(bag) > 0 || query !== ""
  const reset = () => { setSearch(""); setQuery(""); setBag({}); setPage(1) }

  const keyOf = (user: PickedUser) => selection === "email" ? user.email.trim().toLowerCase() : user.id
  const selected = new Set(value.map(keyOf))
  function toggle(row: UserRow) {
    const user = { id: row.ID, name: displayName(row), email: row.Email?.trim() ?? "" }
    const key = keyOf(user)
    if (selection === "email" && !key) return
    onChange(selected.has(key) ? value.filter((item) => keyOf(item) !== key) : [...value, user])
  }

  return (
    <div className={fill ? "flex min-h-0 flex-1 flex-col gap-3" : "space-y-3"}>
      {showSelected && value.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t("admin.notif.broadcast.users.selected", { count: value.length })}>
          {value.map((user) => (
            <li key={user.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 py-0.5 pl-3 pr-1 text-sm text-foreground">
              <span>{user.name}</span>
              <HoverTooltip text={t("admin.notif.broadcast.users.remove")}>
                <button type="button" aria-label={t("admin.notif.broadcast.users.removeNamed", { name: user.name })} onClick={() => onChange(value.filter((item) => item.id !== user.id))} className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
              </HoverTooltip>
            </li>
          ))}
        </ul>
      )}
      <TableWrap fill={fill} minHeight={fill ? undefined : 224} label={t("admin.notif.broadcast.audience.users")} className={fill ? "min-h-0" : "h-80"}
        toolbar={<><SearchInput value={search} onChange={setSearch} label={t("admin.notif.broadcast.users.search")} />
          {defs.length > 0 && <FilterBar defs={defs} bag={bag} onChange={(next) => { setBag(withEventPart(next)); setPage(1) }} pinned={pinned} onPinned={setPinned} />}<ResetFilters active={narrowed} onReset={reset} /></>}
        footer={<TablePagination page={page} pageSize={pageSize} total={total} busy={loading} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1) }} />}>
        {error ? (
          <LoadError message={t("admin.notif.broadcast.users.loadError")} error={error.cause} compact className="h-full" onRetry={() => setReload((n) => n + 1)} />
        ) : loading && rows.length === 0 ? (
          <LoadingArea compact className="h-full" label={t("admin.loading")} />
        ) : rows.length === 0 ? (
          <EmptyState className="h-full" picture="search" message={t("admin.notif.broadcast.users.empty")} />
        ) : (
          <ul aria-busy={loading}>
            {rows.map((row) => {
              const email = row.Email?.trim() ?? ""
              const checked = selected.has(selection === "email" ? email.toLowerCase() : row.ID)
              const unavailable = selection === "email" && !email
              return (
              <li key={row.ID} className="border-b border-border/50 px-3 py-2 last:border-b-0">
                <Checkbox checked={checked} disabled={unavailable || !checked && maxSelected !== undefined && selected.size >= maxSelected} onChange={() => toggle(row)}
                  label={selection === "email" ? <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]"><span>{displayName(row)}</span><span className="text-xs text-muted-foreground">{email || t("admin.errors.settings.userNoEmail")}</span></span>
                    : <PersonRow size="sm" person={row} />} />
              </li>
              )
            })}
          </ul>
        )}
      </TableWrap>
    </div>
  )
}
