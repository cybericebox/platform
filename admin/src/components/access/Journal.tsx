"use client"
import { useT } from "@/i18n/useT"
import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { X } from "lucide-react"
import { listJournal, type JournalEntry, type JournalFilter } from "@/api/access"
import { ColumnsMenu } from "@ui/table/ColumnsMenu"
import { FilterBar } from "@ui/table/FilterBar"
import { bagFromUrl, chosen, serializeCond, urlKey, type FilterBag, type FilterDef } from "@ui/table/filters"
import { TablePagination } from "@ui/table/table-pagination"
import { useCursorTrail } from "@ui/table/useCursorTrail"
import { ResetFilters } from "@ui/table/ResetFilters"
import { useTableView } from "@ui/table/view"
import { TableState, TableWrap, Th, TimeText } from "@ui/table/DsTable"
import { PageHeader } from "@/components/ui/page-header"
import { PageMenu } from "@/components/ui/page-menu"
import { LoadingArea } from "@/components/ui/spinner"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { useAccess } from "@/lib/access"
import { rightLabel, roleName, SEEDED_ROLES, sortRoles } from "@/lib/accessModel"
import { saveCsv } from "@/lib/csv"
import { useUrlState } from "@/lib/useUrlState"
import { useCachedState } from "@/lib/pageCache"
import { formatListDateTime } from "@/lib/locale"

type Picked = { kind: "event" | "module"; id: string; name: string }
type Shown = { key: string; rows: JournalEntry[]; next: string | null }
const PAGE_SIZE = 50
/** The server says only whether there is more: the next page starts before the last entry of this one. */
const nextOf = (page: { Entries: JournalEntry[]; More: boolean }) => page.More && page.Entries.length ? String(page.Entries[page.Entries.length - 1].ID) : null

const COLUMNS = ["when", "who", "action", "subject", "role", "object"] as const

export function Journal({ slices }: { slices?: React.ReactNode }) {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><JournalTable slices={slices} /></Suspense>
}

function JournalTable({ slices }: { slices?: React.ReactNode }) {
  const t = useT()
  const { has, roles } = useAccess()
  const [object, setObject] = useState<Picked | null>(null)
  // A role that is gone is not in the list of roles; it can still be picked from a row.
  const [goneRole, setGoneRole] = useState<{ value: string; label: string } | null>(null)
  const defs = useMemo<FilterDef[]>(() => {
    const options = sortRoles(roles).map((r) => ({ value: r.Key, label: roleName(r.Key, r.Name) }))
    return [
      ...(has("users.view") ? [{ key: "person", label: t("admin.access.journal.subject"), type: "person" } as const] : []),
      { key: "role", label: t("admin.access.journal.role"), type: "choice", ops: ["in"], options: goneRole && !options.some((o) => o.value === goneRole.value) ? [...options, goneRole] : options },
    ]
  }, [t, has, roles, goneRole])
  const [url, setUrl] = useUrlState({ [urlKey("person")]: "", [urlKey("role")]: "", page: "1", at: "", size: "" } as Record<string, string>)
  const [pinned, setPinned] = useState<string[]>([])
  const bag = bagFromUrl(url, defs)
  const setBag = (next: FilterBag) => setUrl({ page: "1", at: "", ...Object.fromEntries(["person", "role"].map((key) => [urlKey(key), serializeCond(next[key])])) })
  const pickObject = (next: Picked | null) => { setObject(next); setUrl({ page: "1", at: "" }) }
  const reset = () => { setBag({}); setObject(null) }
  const { cols, update: updateView, reset: resetView, changed: viewChanged, view } = useTableView({ table: "admin.access-journal", allKeys: COLUMNS, identity: "when", defaultCols: COLUMNS })
  const [data, setData] = useCachedState<Shown | null>("access:journal", null)
  const [failure, setFailure] = useState<{ key: string; cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)
  const latest = useRef(0)
  const filter: JournalFilter = { personIDs: chosen(bag, "person"), roles: chosen(bag, "role"), eventID: object?.kind === "event" ? object.id : undefined, moduleID: object?.kind === "module" ? object.id : undefined }
  const query = JSON.stringify(filter)
  const page = Math.max(1, Number(url.page) || 1)
  const pageSize = Number(url.size || view.size) || PAGE_SIZE
  const at = url.at
  const key = `${query}|${pageSize}|${at}|${reload}`
  const read = (start: string | null) => listJournal({ ...(JSON.parse(query) as JournalFilter), before: start ? Number(start) : undefined, pageSize })

  useEffect(() => {
    const request = ++latest.current
    read(at)
      .then((answer) => { if (request === latest.current) { setData({ key, rows: answer.Entries, next: nextOf(answer) }); setFailure(null) } })
      .catch((cause) => { if (request === latest.current) setFailure({ key, cause }) })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything a read depends on
  }, [key, setData])

  const shown = data?.key === key ? data : null
  const trail = useCursorTrail({
    viewKey: `admin.access-journal:${query}|${pageSize}`, on: true, page, at, next: shown?.next ?? null, total: null,
    step: async (start) => ({ next: nextOf(await read(start)) }),
    go: (to, start) => setUrl({ page: String(to), at: start }),
  })

  const failed = failure?.key === key
  const rows = data?.rows
  const state = failed ? "error" : !rows ? "loading" : rows.length === 0 ? "empty" : null
  const filtered = !!bag.person || !!object || !!bag.role

  // Every entry of the current filters, part by part.
  async function exportRows() {
    const all: JournalEntry[] = []
    for (;;) {
      const page = await listJournal({ ...filter, before: all.at(-1)?.ID, pageSize: 100 })
      all.push(...page.Entries)
      if (!page.More || page.Entries.length === 0) break
    }
    saveCsv([cols.map((column) => t(`admin.access.journal.${column}`)), ...all.map((entry) => cols.map((column) => textOf(entry, column)))], "access-journal.csv")
  }

  // Without the right to personal data the server sends no names; a person shows as the start of their id.
  const who = (id: string | null, name: string) => !id ? null : has("users.view")
    ? <Link href={`/users/detail?id=${encodeURIComponent(id)}`} className="hover:underline">{name || id.slice(0, 8)}</Link>
    : name || id.slice(0, 8)

  // A role that is gone leaves only its key in the journal.
  const roleCell = (entry: JournalEntry) => {
    const name = roles.find((r) => r.Key === entry.Role)?.Name ?? entry.RoleName
    return name || SEEDED_ROLES.has(entry.Role) ? roleName(entry.Role, name) : t("admin.access.journal.deletedRole")
  }

  const subjectName = (entry: JournalEntry) => entry.SubjectType === "group" ? entry.SubjectName || entry.GroupName || entry.SubjectID?.slice(0, 8) || ""
    // An invitation has no account yet; its address is personal data, so it may be empty.
    : entry.SubjectType === "invitation" ? entry.SubjectEmail || t("admin.access.journal.invitation")
    : entry.SubjectName || entry.SubjectID?.slice(0, 8) || ""
  const actionName = (entry: JournalEntry) => t(`admin.access.action.${entry.Action.replace(".", "_")}`)
  const objectName = (entry: JournalEntry) => {
    const kind = entry.EventID ? "event" : entry.ModuleID ? "module" : null
    if (!kind) return entry.Action.startsWith("group.") || entry.Action.startsWith("member.") ? entry.GroupName || (entry.SubjectType === "group" ? entry.SubjectName : "") : t("admin.access.kind.platform")
    // A server without the flag sends no name for what is gone.
    if (entry.ObjectDeleted ?? !entry.ObjectName) return t(kind === "event" ? "admin.access.journal.deletedEvent" : "admin.access.journal.deletedModule")
    return entry.ObjectName || t(`admin.access.kind.${kind}`)
  }
  function textOf(entry: JournalEntry, column: string): string {
    switch (column) {
      case "when": return formatListDateTime(entry.At)
      case "who": return entry.ActorID ? entry.ActorName || entry.ActorID.slice(0, 8) : t("admin.access.journal.system")
      case "action": return actionName(entry)
      case "subject": return subjectName(entry)
      case "role": return entry.Role ? [roleCell(entry), ...(entry.AddedRights ?? []).map((right) => `+${rightLabel(right)}`), ...(entry.RemovedRights ?? []).map((right) => `−${rightLabel(right)}`)].join("; ") : ""
      default: return objectName(entry)
    }
  }

  const objectCell = (entry: JournalEntry) => {
    const kind = entry.EventID ? "event" : entry.ModuleID ? "module" : null
    if (!kind && (entry.Action.startsWith("group.") || entry.Action.startsWith("member."))) {
      const groupID = entry.GroupID ?? (entry.SubjectType === "group" ? entry.SubjectID : null)
      if (!groupID) return null
      return <Link href={`/access/groups/detail?id=${encodeURIComponent(groupID)}`} className="hover:underline">{entry.GroupName || entry.SubjectName || groupID.slice(0, 8)}</Link>
    }
    if (!kind) return t("admin.access.kind.platform")
    const id = (entry.EventID ?? entry.ModuleID)!
    const name = objectName(entry)
    return <button type="button" className="text-left hover:underline" aria-label={t("admin.access.journal.filterBy", { name })} onClick={() => pickObject({ kind, id, name })}>{name}</button>
  }

  function cell(entry: JournalEntry, column: string) {
    switch (column) {
      case "when": return <TimeText iso={entry.At}>{formatListDateTime(entry.At)}</TimeText>
      case "who": return entry.ActorID ? who(entry.ActorID, entry.ActorName) : t("admin.access.journal.system")
      case "action": return actionName(entry)
      case "subject": return entry.SubjectType === "group" && entry.SubjectID ? <Link href={`/access/groups/detail?id=${encodeURIComponent(entry.SubjectID)}`} className="hover:underline">{subjectName(entry)}</Link>
        : entry.SubjectType === "user" ? who(entry.SubjectID, entry.SubjectName) : subjectName(entry)
      case "role": return entry.Role ? <>
        <button type="button" className="text-left hover:underline" aria-label={t("admin.access.journal.filterBy", { name: roleCell(entry) })}
          onClick={() => { setGoneRole({ value: entry.Role, label: roleCell(entry) }); setBag({ ...bag, role: { op: "in", v: [entry.Role] } }) }}>{roleCell(entry)}</button>
        <RightsChange added={entry.AddedRights ?? []} removed={entry.RemovedRights ?? []} />
      </> : null
      default: return objectCell(entry)
    }
  }

  return (
    <div className="ib-index">
      <PageHeader title={t("admin.nav.audit")} actions={<PageMenu onExport={exportRows} disabled={!rows?.length} />} />
      {slices}

      <TableWrap fill label={t("admin.nav.accessJournal")} rows={10} className="min-h-0"
        toolbar={<>
          <FilterBar defs={defs} bag={bag} onChange={setBag} pinned={pinned} onPinned={setPinned} />
          {object && <Chip name={object.name} label={t("admin.access.journal.clearObject")} onClear={() => pickObject(null)} />}
          <ResetFilters active={filtered && state !== "empty"} onReset={reset} />
          <span className="ml-auto"><ColumnsMenu cols={cols} allKeys={COLUMNS} identity="when" label={(column) => t(`admin.access.journal.${column}`)} onChange={(next) => updateView({ cols: next })} onReset={resetView} resettable={viewChanged} /></span>
        </>}
        footer={<TablePagination page={page} pageSize={pageSize} total={null} cursor={{ hasNext: !!shown?.next }} busy={!!data && data.key !== key && !failed} unknown={!data || failed} onPage={trail.goToPage}
          onPageSize={(size) => { updateView({ size: String(size) }); setUrl({ size: String(size), page: "1", at: "" }) }} />}>
        <table aria-label={t("admin.nav.accessJournal")} className="ib-table ib-table--cards">
          <thead><tr>{cols.map((column) => <Th key={column}>{t(`admin.access.journal.${column}`)}</Th>)}</tr></thead>
          {state ? <TableState colSpan={cols.length} kind={state} message={t(state === "error" ? "admin.access.journal.loadError" : filtered ? "admin.access.journal.emptyFiltered" : "admin.access.journal.empty")} picture={filtered ? "search" : "table"}
            onReset={filtered ? reset : undefined}
            error={failure?.cause} onRetry={() => { setFailure(null); setReload((n) => n + 1) }} /> : (
            <tbody>{rows!.map((entry) => (
              <tr key={entry.ID}>{cols.map((column) => {
                // An empty cell carries no label, so a phone card does not list it.
                const content = cell(entry, column)
                return <td key={column} className={column === "when" ? "ib-table__dim" : content ? undefined : "max-md:hidden"} data-label={content ? t(`admin.access.journal.${column}`) : undefined}>{content}</td>
              })}</tr>
            ))}</tbody>
          )}
        </table>
      </TableWrap>
    </div>
  )
}

function Chip({ name, label, onClear }: { name: string; label: string; onClear: () => void }) {
  return (
    <div className="inline-flex h-8 pointer-coarse:h-11 max-w-full items-center gap-2 rounded-md border border-border bg-card px-3 text-sm">
      <span className="min-w-0 max-w-64 truncate">{name}</span>
      <button type="button" onClick={onClear} aria-label={label} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>
    </div>
  )
}

// How many rights a change of a role added and took away; the names on hover or focus.
function RightsChange({ added, removed }: { added: string[]; removed: string[] }) {
  const t = useT()
  return (
    <span className="ml-2 inline-flex gap-2 text-xs text-muted-foreground">
      {([["admin.access.journal.added", added], ["admin.access.journal.removed", removed]] as const).map(([key, rights]) => rights.length > 0 && (
        <HoverTooltip key={key} text={rights.map(rightLabel).join("\n")}><span tabIndex={0}>{t(key, { count: rights.length })}</span></HoverTooltip>
      ))}
    </span>
  )
}
