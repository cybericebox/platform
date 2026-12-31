"use client"
import { useT } from "@/i18n/useT"
import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Send } from "lucide-react"
import { bulkUsers, getUserFacets, listUsers, resendInvitation, type BulkAction, type UserQuery, type UserRow } from "@/api/users"
import { tPlural } from "@/i18n/plural"
import { signInMethod } from "@/lib/signInMethod"
import { errorOr } from "@/i18n/apiError"
import { RoleBadge, StatusBadge } from "@/components/users/RoleStatusBadge"
import { Badge } from "@/components/ui/badge"
import { Avatar } from "@/components/ui/avatar"
import { Checkbox } from "@/components/ui/checkbox"
import { SearchInput } from "@ui/table/search-input"
import { PageHeader } from "@/components/ui/page-header"
import { SortTh, TableState, TableWrap, Th, TimeText } from "@ui/table/DsTable"
import { useAutoDrop } from "@ui/table/useAutoDrop"
import { ColumnsMenu } from "@ui/table/ColumnsMenu"
import { FilterBar, type FacetSource } from "@ui/table/FilterBar"
import { ResetFilters } from "@ui/table/ResetFilters"
import { ResizeHandle } from "@ui/table/ResizeHandle"
import { SelectionBar } from "@ui/table/SelectionBar"
import { columnWidth, sameCols } from "@ui/table/columns"
import { cn } from "@/utils/cn"
import { activeCount, bagFromUrl, serializeCond, urlKey, type FilterBag, type FilterDef } from "@ui/table/filters"
import { useTableView } from "@ui/table/view"
import { useUrlState } from "@/lib/useUrlState"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { onServiceRestored } from "@/lib/serviceStatus"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useRole } from "@/lib/useRole"
import { PLATFORM_ROLES, roleLabel } from "@/lib/roles"
import { PEOPLE_FILTER_KEYS, usePeopleFilters, withEventPart } from "@/components/users/peopleFilters"
import { useAccess, useManagesAccounts } from "@/lib/access"
import { roleName } from "@/lib/accessModel"
import InviteUsersDialog from "@/components/users/InviteUsersDialog"
import { LoadingArea } from "@/components/ui/spinner"
import { TablePagination } from "@ui/table/table-pagination"
import { toast } from "@/components/ui/toast"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { formatListDateTime } from "@/lib/locale"
import { relativeTime } from "@/utils/relativeTime"
import { isUnsetDate } from "@/lib/dates"

export type { UserRow }

const STATUSES = ["active", "blocked", "incomplete"]
const SIGN_IN = ["password", "google", "passkey"]
const BULK_LIMIT = 200
const SELECT_W = 44
const ACTIONS_W = 56

function fullName(u: UserRow): string {
  const n = `${u.FirstName ?? ""} ${u.LastName ?? ""}`.trim()
  return n || u.Email
}

// The columns: key, header text, sort field (the API's sortBy), configured width. «user» is the pinned identity.
// A phone row is at most three lines: the person with the status, the address, then the role and when they were seen.
const PHONE: Record<string, "end" | "sub" | "hide" | undefined> = { status: "end", email: "sub", signIn: "hide", created: "hide" }

const COLUMNS = [
  // With the select and the actions columns all of them fit a 1440px screen; a wider one stretches them.
  // Sized by content: the name and the address take the free room and are cut, down to `grow`; then columns are
  // given up in the order of `drop`. The widths are what a dragged table starts from.
  { key: "user", label: "admin.users.col.user", sort: "name", width: 180, grow: 180 },
  { key: "email", label: "admin.users.col.email", sort: "email", width: 190, grow: 170 },
  { key: "role", label: "admin.users.col.role", sort: "role", width: 140, drop: 3 },
  { key: "status", label: "admin.users.col.status", sort: "status", width: 150 },
  { key: "signIn", label: "admin.users.col.signIn", sort: "signIn", width: 170, drop: 2 },
  { key: "lastSeen", label: "admin.users.col.lastSeen", sort: "lastSeen", width: 154 },
  { key: "created", label: "admin.users.col.created", sort: "created", width: 170, drop: 1 },
] as const
const ALL_KEYS = COLUMNS.map((c) => c.key)
const IDENTITY = "user"
const colOf = (key: string) => COLUMNS.find((c) => c.key === key)!
const FILTER_KEYS = ["role", "status", "confirmed", "signIn", "inactive", ...PEOPLE_FILTER_KEYS]

// What a bulk action does: the permission it needs, the confirmation texts and the busy label (AGENTS.md: ConfirmDialog, busy buttons).
const BULK: Record<BulkAction, { permission: string; danger: boolean; busy: string }> = {
  "resend-invitation": { permission: "users.invite", danger: false, busy: "busy.sending" },
  block: { permission: "users.status.write", danger: true, busy: "busy.blocking" },
  unblock: { permission: "users.status.write", danger: false, busy: "busy.unblocking" },
  "end-sessions": { permission: "users.status.write", danger: true, busy: "busy.endingSessions" },
}
const BULK_ORDER: BulkAction[] = ["resend-invitation", "block", "unblock", "end-sessions"]

function UsersList() {
  const t = useT()
  const { view, cols, update, reset, changed, serverView } = useTableView({ table: "admin.users", allKeys: ALL_KEYS, identity: IDENTITY, defaultCols: ALL_KEYS })
  const filterDefaults = Object.fromEntries(FILTER_KEYS.map((key) => [urlKey(key), ""]))
  const [query, setQuery] = useUrlState({ q: "", page: "1", size: view.size ?? "50", sort: view.sort ?? "created", dir: view.dir ?? "desc", ...filterDefaults })
  // The saved view arrives after the address was read: its sort and page size apply unless the address names its own.
  useEffect(() => {
    if (!serverView) return
    const own = new URLSearchParams(window.location.search)
    const patch: Record<string, string> = {}
    if (serverView.sort && !own.has("sort") && !own.has("dir")) { patch.sort = serverView.sort; patch.dir = serverView.dir ?? "asc" }
    if (serverView.size && !own.has("size")) patch.size = serverView.size
    if (Object.keys(patch).length > 0) setQuery(patch)
  }, [serverView, setQuery])
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Number(query.size) || 50
  const sortBy = query.sort
  const sortDir: "asc" | "desc" = query.dir === "asc" ? "asc" : "desc"
  const debounced = query.q

  const access = useAccess()
  const manages = useManagesAccounts()
  const byAccess = access.status === "ready"
  const roleHeader = t(byAccess ? "admin.users.col.roles" : "admin.users.col.role")
  // The roles of the list: those held on everything, «user» for who holds none.
  const roleOptions = useMemo(() => byAccess && access.roles.length
    ? ["user", ...access.roles.filter((r) => r.Kind === "platform").map((r) => r.Key)].map((value) => ({ value, label: value === "user" ? roleLabel(value) : roleName(value, access.roles.find((r) => r.Key === value)?.Name) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts come from helpers that read the language, t stands for it
    : PLATFORM_ROLES.map((value) => ({ value, label: roleLabel(value) })), [byAccess, access.roles, t])

  const people = usePeopleFilters(!!(query as Record<string, string>)[urlKey("event")])
  // The page declares its fields once; the operators are the ones the API understands.
  const defs = useMemo<FilterDef[]>(() => [
    { key: "role", label: roleHeader, type: "choice", ops: ["in"], options: roleOptions },
    { key: "status", label: t("admin.users.col.status"), type: "choice", ops: ["in"], options: STATUSES.map((value) => ({ value, label: t(`admin.status.${value}`) })) },
    { key: "confirmed", label: t("admin.users.filterConfirmed"), type: "boolean", ops: ["is"] },
    { key: "signIn", label: t("admin.users.col.signIn"), type: "choice", ops: ["in"], options: SIGN_IN.map((value) => ({ value, label: signInMethod(value) })) },
    { key: "inactive", label: t("admin.users.filterInactive"), type: "number", ops: ["gte"] },
    ...people,
  ], [roleHeader, roleOptions, people, t])
  const bag = bagFromUrl(query, defs)

  const [search, setSearch] = useState(query.q)
  // The same request opened again shows its rows at once and refreshes them quietly.
  const cacheKey = `users:${JSON.stringify({ search: query.q, bag, page, pageSize, sortBy, sortDir })}`
  const [{ users, total }, setList] = useCachedState<{ users: UserRow[]; total: number }>(cacheKey, { users: [], total: 0 }, true)
  const [loading, setLoading] = useState(() => !hasCached(cacheKey))
  const [error, setError] = useState<{ cause: unknown } | null>(null)

  const { can, me } = useRole()
  // The dashboard's "Invite users" opens the list with the invitation dialog (?invite=1).
  const [inviteOpen, setInviteOpen] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("invite"))
  const [reloadKey, setReloadKey] = useState(0)
  const tableScrollRef = useRef<HTMLDivElement>(null)

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulk, setBulk] = useState<BulkAction | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)
  const [resending, setResending] = useState<string | null>(null)
  const [gathering, setGathering] = useState(false)
  const selectAllRef = useRef<HTMLInputElement>(null)
  const [live, setLive] = useState<Record<string, number>>({})

  // Any change of the view starts a new selection: the chosen rows would no longer be the rows on screen.
  function change(patch: Record<string, string>) {
    setSelected(new Set())
    setQuery(patch)
    if ("size" in patch) update({ size: patch.size })
  }
  function setBag(chosen: FilterBag) {
    const next = withEventPart(chosen)
    change({ page: "1", ...Object.fromEntries(FILTER_KEYS.map((key) => [urlKey(key), serializeCond(next[key])])) })
  }

  // Debounce the search box into the URL; an unchanged query must not reset the page the user moved to.
  useEffect(() => {
    const next = search.trim()
    if (next === debounced) return
    const id = setTimeout(() => { setSelected(new Set()); setQuery({ q: next, page: "1" }) }, 300)
    return () => clearTimeout(id)
  }, [search, debounced, setQuery])

  const request: UserQuery = { search: debounced, bag, page, pageSize, sortBy, sortDir }
  const requestKey = JSON.stringify(request)

  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) { setLoading(!hasCached(`users:${requestKey}`)); setError(null) } })
    listUsers(JSON.parse(requestKey) as UserQuery)
      .then((d) => { if (active) setList({ users: d.Items ?? [], total: d.Total ?? 0 }) })
      .catch((cause) => { if (active) setError({ cause }) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [requestKey, reloadKey, setList])

  useEffect(() => onServiceRestored(() => setReloadKey((key) => key + 1)), [])

  function goToPage(next: number) {
    if (tableScrollRef.current) tableScrollRef.current.scrollTop = 0
    change({ page: String(next) })
  }

  function sort(field: string) {
    const nextDir = field === sortBy ? sortDir === "asc" ? "desc" : "asc"
      : field === "created" || field === "lastSeen" ? "desc" : "asc"
    update({ sort: field, dir: nextDir })
    change({ sort: field, dir: nextDir, page: "1" })
  }

  const facets: FacetSource = (def, others) => getUserFacets(def.key, debounced, others)
  const filtered = activeCount(bag) > 0 || query.q !== ""
  function resetFilters() {
    setSearch("")
    setBag({})
    setQuery({ q: "" })
  }

  const firstLoad = loading && users.length === 0
  const stateKind = error ? "error" : firstLoad ? "loading" : users.length === 0 ? "empty" : null

  // The viewer and accounts of an equal or higher role cannot be selected (the server refuses them too).
  const selectable = (u: UserRow) => u.ID !== me?.ID && manages(u)
  const selectableIds = users.filter(selectable).map((u) => u.ID)
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id))
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selected.size > 0 && !allSelected
  }, [selected, allSelected])

  function toggleOne(id: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // "Select all matching the filter": reads the other pages (a bulk action takes at most BULK_LIMIT accounts).
  async function selectAllMatching() {
    setGathering(true)
    try {
      const ids = new Set<string>()
      for (let at = 1; ids.size < total && at <= Math.ceil(BULK_LIMIT / 100); at += 1) {
        const res = await listUsers({ ...request, page: at, pageSize: 100 })
        for (const u of res.Items ?? []) if (selectable(u)) ids.add(u.ID)
        if ((res.Items ?? []).length < 100) break
      }
      setSelected(ids)
    } catch (err) {
      toast.error(errorOr(err, t("admin.users.loadError")))
    } finally {
      setGathering(false)
    }
  }

  const bulkActions = BULK_ORDER.filter((action) => can(BULK[action].permission))
  const retry = () => { setError(null); setLoading(true); setReloadKey((k) => k + 1) }

  async function runBulk() {
    if (!bulk) return
    setBulkBusy(true)
    setBulkError(null)
    try {
      const results = await bulkUsers(bulk, [...selected])
      const done = results.filter((r) => r.Ok).length
      const skipped = selected.size - done
      if (skipped > 0) toast.error(t("admin.users.bulk.partial", { done, skipped }))
      else toast.success(tPlural("admin.users.bulk.done", done))
      setBulk(null)
      setSelected(new Set())
      setReloadKey((k) => k + 1)
    } catch (err) {
      setBulkError(errorOr(err, t("admin.users.bulk.error")))
    } finally {
      setBulkBusy(false)
    }
  }

  async function resend(user: UserRow) {
    setResending(user.ID)
    try {
      await resendInvitation(user.ID)
      toast.success(t("admin.users.resend.done", { email: user.Email }))
    } catch (err) {
      toast.error(errorOr(err, t("admin.users.resend.error")))
    } finally {
      setResending(null)
    }
  }

  const selectCount = selected.size
  const canResend = can("users.invite")
  const hasSelect = bulkActions.length > 0
  const widthOf = (key: string) => live[key] ?? columnWidth(colOf(key).width, view.widths?.[key])
  const fixed = (hasSelect ? SELECT_W : 0) + ACTIONS_W
  const sized = cols.every((key) => widthOf(key) === colOf(key).width)
  const growOf = (key: string) => { const col = colOf(key); return sized && "grow" in col ? col.grow : undefined }
  const dropOf = (key: string) => { const col = colOf(key); return "drop" in col ? col.drop : undefined }
  const tableRef = useRef<HTMLTableElement>(null)
  // A person's own set of columns is never cut.
  const order = sized && sameCols(cols, ALL_KEYS) ? cols.filter(dropOf).sort((a, b) => dropOf(a)! - dropOf(b)!) : []
  const gone = useAutoDrop(tableScrollRef, tableRef, order, users)
  const shown = cols.filter((key) => !gone.has(key))
  const grows = shown.filter(growOf).length
  const tableWidth = fixed + shown.reduce((sum, key) => sum + widthOf(key), 0)
  const colCount = shown.length + (hasSelect ? 1 : 0) + 1
  const canSelectAll = selectCount < total && total <= BULK_LIMIT && total > selectCount

  const cell = (key: string, u: UserRow) => {
    switch (key) {
      case "user": return <div className="ib-person">
        <Avatar picture={u.Picture} firstName={u.FirstName} lastName={u.LastName} email={u.Email} />
        <Link href={`/users/detail?id=${u.ID}`} data-overflow-tip={fullName(u)} className="ib-table__name block min-w-0 truncate py-1 hover:underline">{fullName(u)}</Link>
      </div>
      case "email": return u.Email
      case "role": {
        if (!byAccess) return <RoleBadge role={u.Role} size="sm" />
        const held = (u.Roles ?? []).filter((key) => key !== "user")
        return held.length ? <span className="inline-flex flex-wrap gap-1 align-middle">{held.map((key) => <Badge key={key} size="sm">{roleName(key, access.roles.find((r) => r.Key === key)?.Name)}</Badge>)}</span> : "—"
      }
      case "status": return <StatusBadge status={u.Status} size="sm" />
      case "signIn": return u.SignInMethods?.length ? u.SignInMethods.map(signInMethod).join(", ") : "—"
      case "lastSeen": return isUnsetDate(u.LastSeen) ? t("admin.users.never") : <HoverTooltip text={formatListDateTime(u.LastSeen)}><span><TimeText iso={u.LastSeen}>{relativeTime(u.LastSeen)}</TimeText></span></HoverTooltip>
      default: return <TimeText iso={u.CreatedAt}>{formatListDateTime(u.CreatedAt)}</TimeText>
    }
  }

  const toolbar = selectCount > 0 && hasSelect
    ? <SelectionBar count={selectCount} onClear={() => setSelected(new Set())} selectAll={canSelectAll ? { total, busy: gathering, onSelect: () => void selectAllMatching() } : undefined}>
      {bulkActions.map((action) => (
        <Button key={action} type="button" variant="outline" onClick={() => { setBulkError(null); setBulk(action) }}>{t(`admin.users.bulk.${action}`)}</Button>
      ))}
    </SelectionBar>
    : <>
      <SearchInput value={search} onChange={setSearch} label={t("admin.users.search")} />
      <FilterBar defs={defs} bag={bag} onChange={setBag} pinned={view.pinned ?? []} onPinned={(pinned) => update({ pinned })} facets={facets} />
      {/* over an empty result the button stands in the middle: once */}
      <ResetFilters active={filtered && stateKind !== "empty"} onReset={resetFilters} />
      <span className="ml-auto">
        <ColumnsMenu cols={shown} allKeys={ALL_KEYS} identity={IDENTITY} label={(key) => t(colOf(key).label)} onChange={(next) => update({ cols: next })} onReset={reset} resettable={changed} />
      </span>
    </>

  return (
    <div className="ib-index">
      <PageHeader title={t("admin.users.title")} onTitleLine="always"
        actions={can("users.invite") ? <Button className="shrink-0" onClick={() => setInviteOpen(true)}>{t("admin.users.invite.button")}</Button> : undefined} />

      <InviteUsersDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        onClosed={() => { goToPage(1); setError(null); setReloadKey((k) => k + 1) }}
      />

      <TableWrap fill scrollRef={tableScrollRef} label={t("admin.users.title")} rows={8} className="min-h-0" toolbar={toolbar}
        footer={<TablePagination page={page} pageSize={pageSize} total={total} busy={loading} unknown={!!error || firstLoad}
          onPage={goToPage} onPageSize={(size) => change({ size: String(size), page: "1" })} />}>
        <table ref={tableRef} aria-busy={loading} style={{ width: sized ? "100%" : tableWidth, minWidth: "100%" }}
          className={`ib-table ib-table--cards ib-table--rows users-table ${sized ? "ib-table--content" : "ib-table--fixed"}${hasSelect ? " ib-table--selectable" : ""}${loading && !firstLoad ? " is-refreshing" : ""}`} aria-label={t("admin.users.title")}>
          <colgroup>
            {hasSelect && <col style={{ width: SELECT_W }} />}
            {shown.map((key) => <col key={key} style={{ width: !sized ? widthOf(key) : growOf(key) ? `${Math.floor(100 / grows)}%` : undefined }} />)}
            <col style={{ width: ACTIONS_W }} />
          </colgroup>
          <thead>
            <tr>
              {hasSelect && <th scope="col" className="ib-table__select">
                <Checkbox ref={selectAllRef} aria-label={t("ui.table.selectAll")} checked={allSelected} disabled={selectableIds.length === 0}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(selectableIds))} />
              </th>}
              {shown.map((key) => {
                const col = colOf(key)
                return <SortTh key={key} className={key === IDENTITY ? "ib-table__pin" : undefined} label={key === "role" ? roleHeader : t(col.label)} field={col.sort} activeField={sortBy} direction={sortDir} onSort={sort}>
                  <ResizeHandle width={widthOf(key)} label={t(col.label)} onLive={(w) => setLive((current) => ({ ...current, [key]: w }))}
                    onCommit={(w) => { setLive((current) => { const next = { ...current }; delete next[key]; return next }); update({ widths: { ...view.widths, [key]: w } }) }} />
                  {growOf(key) && <span aria-hidden className="ib-table__least" style={{ width: growOf(key) }} />}
                </SortTh>
              })}
              <Th className="ib-table__actions"><span className="sr-only">{t("admin.users.col.actions")}</span></Th>
            </tr>
          </thead>
          {stateKind ? (
            <TableState colSpan={colCount} kind={stateKind}
              message={error ? t("admin.users.loadError") : t(filtered ? "admin.users.empty" : can("users.invite") ? "admin.users.emptyInitial" : "admin.users.emptyInitialReadonly")}
              picture={filtered ? "search" : "table"} onReset={filtered ? resetFilters : undefined}
              error={error?.cause} onRetry={retry} />
          ) : (
            <tbody className={loading ? "pointer-events-none" : undefined}>
              {users.map((u) => (
                <tr key={u.ID} aria-selected={selected.has(u.ID) || undefined}>
                  {hasSelect && <td className="ib-table__select">
                    <Checkbox aria-label={t("ui.table.selectRow", { name: fullName(u) })} checked={selected.has(u.ID)} disabled={!selectable(u)} onChange={() => toggleOne(u.ID)} />
                  </td>}
                  {shown.map((key) => key === IDENTITY
                    ? <td key={key} className={cn("ib-table__primary ib-table__pin", growOf(key) && "ib-table__grow")} data-phone="main">{cell(key, u)}</td>
                    : <td key={key} className={cn((key === "email" || key === "signIn" || key === "lastSeen" || key === "created") && "ib-table__dim", growOf(key) && "ib-table__grow") || undefined} data-overflow-tip={growOf(key) && key === "email" ? u.Email : undefined} data-label={key === "role" ? roleHeader : t(colOf(key).label)}
                        data-phone={(key === "email" && fullName(u) === u.Email) || (key === "role" && byAccess && !(u.Roles ?? []).some((role) => role !== "user")) ? "hide" : PHONE[key]} data-short={key === "lastSeen" ? t("ui.table.labelValue", { label: t("admin.users.col.lastSeen"), value: isUnsetDate(u.LastSeen) ? t("admin.users.never") : relativeTime(u.LastSeen) }) : undefined}>{cell(key, u)}</td>)}
                  <td className="ib-table__actions">
                    {canResend && u.Status === "incomplete" && selectable(u) && (
                      // An icon, so that the column takes no room from the data; its name is in the label and the hint.
                      <HoverTooltip text={t("admin.users.resend.button")}><Button type="button" size="icon" variant="outline" aria-label={t(resending === u.ID ? "busy.sending" : "admin.users.resend.button")} busy={resending === u.ID} busyLabel="" onClick={() => void resend(u)}>
                        <Send aria-hidden="true" className="h-4 w-4" />
                      </Button></HoverTooltip>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </TableWrap>

      <ConfirmDialog open={bulk !== null} onCancel={() => { if (!bulkBusy) setBulk(null) }} tone={bulk && BULK[bulk].danger ? "danger" : "default"}
        busy={bulkBusy} busyLabel={t(bulk ? BULK[bulk].busy : "busy.applying")} error={bulkError}
        title={bulk ? tPlural(`admin.users.bulk.${bulk}.title`, selectCount) : ""}
        description={bulk ? t(`admin.users.bulk.${bulk}.body`) : undefined}
        confirmLabel={bulk ? t(`admin.users.bulk.${bulk}.confirm`) : ""}
        onConfirm={() => void runBulk()} />
    </div>
  )
}

export default function Page() {
  const t = useT()
  return (
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}>
      <UsersList />
    </Suspense>
  )
}
