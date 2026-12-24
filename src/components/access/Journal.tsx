"use client"
import { useT } from "@/i18n/useT"
import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { X } from "lucide-react"
import { listJournal, type JournalEntry, type JournalFilter } from "@/api/access"
import { AuditUserFilter, type PickedUser } from "@/components/audit/AuditUserFilter"
import { TableState, TableWrap, Th, TimeText } from "@/components/common/DsTable"
import { PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { LoadError } from "@/components/ui/load-error"
import { useAccess } from "@/lib/access"
import { rightLabel, roleName, SEEDED_ROLES } from "@/lib/accessModel"
import { useCachedState } from "@/lib/pageCache"
import { formatListDateTime } from "@/lib/locale"

type Picked = { kind: "event" | "module"; id: string; name: string }
type Shown = { key: string; rows: JournalEntry[]; more: boolean }

const COLUMNS = ["when", "who", "action", "subject", "role", "object"] as const

export function Journal() {
  const t = useT()
  const { has, roles } = useAccess()
  const [person, setPerson] = useState<PickedUser | null>(null)
  const [object, setObject] = useState<Picked | null>(null)
  const [role, setRole] = useState<{ key: string; name: string } | null>(null)
  const [data, setData] = useCachedState<Shown | null>("access:journal", null)
  const [failure, setFailure] = useState<{ key: string; cause: unknown } | null>(null)
  const [moreBusy, setMoreBusy] = useState(false)
  const [moreError, setMoreError] = useState<unknown>(null)
  const [reload, setReload] = useState(0)
  const latest = useRef(0)
  const filter: JournalFilter = { personID: person?.id, role: role?.key, eventID: object?.kind === "event" ? object.id : undefined, moduleID: object?.kind === "module" ? object.id : undefined }
  const key = `${JSON.stringify(filter)}|${reload}`

  useEffect(() => {
    const request = ++latest.current
    listJournal(JSON.parse(key.slice(0, key.lastIndexOf("|"))) as JournalFilter)
      .then((page) => { if (request === latest.current) { setData({ key, rows: page.Entries, more: page.More }); setFailure(null) } })
      .catch((cause) => { if (request === latest.current) setFailure({ key, cause }) })
  }, [key, setData])

  async function loadMore() {
    const rows = data?.rows
    if (!rows?.length) return
    const request = ++latest.current
    setMoreBusy(true)
    setMoreError(null)
    try {
      const page = await listJournal({ ...filter, before: rows[rows.length - 1].ID })
      if (request === latest.current) setData({ key, rows: [...rows, ...page.Entries], more: page.More })
    } catch (cause) {
      setMoreError(cause)
    } finally {
      setMoreBusy(false)
    }
  }

  const failed = failure?.key === key
  const rows = data?.rows
  const state = failed ? "error" : !rows ? "loading" : rows.length === 0 ? "empty" : null
  const filtered = !!person || !!object || !!role

  // Without the right to personal data the server sends no names; a person shows as the start of their id.
  const who = (id: string | null, name: string) => !id ? null : has("users.view")
    ? <Link href={`/users/detail?id=${encodeURIComponent(id)}`} className="hover:underline">{name || id.slice(0, 8)}</Link>
    : name || id.slice(0, 8)

  // A role that is gone leaves only its key in the journal.
  const roleCell = (entry: JournalEntry) => {
    const name = roles.find((r) => r.Key === entry.Role)?.Name ?? entry.RoleName
    return name || SEEDED_ROLES.has(entry.Role) ? roleName(entry.Role, name) : t("admin.access.journal.deletedRole")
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
    // A server without the flag sends no name for what is gone.
    const gone = entry.ObjectDeleted ?? !entry.ObjectName
    const name = gone ? t(kind === "event" ? "admin.access.journal.deletedEvent" : "admin.access.journal.deletedModule") : entry.ObjectName || t(`admin.access.kind.${kind}`)
    return <button type="button" className="text-left hover:underline" aria-label={t("admin.access.journal.filterBy", { name })} onClick={() => setObject({ kind, id, name })}>{name}</button>
  }

  return (
    <div className="ib-index">
      <PageHeader title={t("admin.nav.accessJournal")} />

      <TableWrap fill label={t("admin.nav.accessJournal")} rows={10} className="min-h-0"
        toolbar={<>
        {has("users.view") && <AuditUserFilter value={person} onChange={setPerson} placeholder={t("admin.access.journal.person")} />}
        {object && <Chip name={object.name} label={t("admin.access.journal.clearObject")} onClear={() => setObject(null)} />}
        {role && <Chip name={role.name} label={t("admin.access.journal.clearRole")} onClear={() => setRole(null)} />}
      </>}
        footer={(data?.more || moreError) && !state ? <div className="flex shrink-0 justify-center">
        {moreError ? <LoadError compact message={t("admin.access.journal.loadError")} error={moreError} onRetry={() => void loadMore()} className="min-h-0 w-auto py-0" />
          : <Button variant="outline" busy={moreBusy} busyLabel={t("busy.loading")} onClick={() => void loadMore()}>{t("admin.access.journal.more")}</Button>}
      </div> : null}>
        <table aria-label={t("admin.nav.accessJournal")} className="ib-table ib-table--cards">
          <thead><tr>{COLUMNS.map((column) => <Th key={column}>{t(`admin.access.journal.${column}`)}</Th>)}</tr></thead>
          {state ? <TableState colSpan={COLUMNS.length} kind={state} message={t(state === "error" ? "admin.access.journal.loadError" : filtered ? "admin.access.journal.emptyFiltered" : "admin.access.journal.empty")} picture={filtered ? "search" : "table"}
            onReset={filtered ? () => { setPerson(null); setObject(null); setRole(null) } : undefined}
            error={failure?.cause} onRetry={() => { setFailure(null); setReload((n) => n + 1) }} /> : (
            <tbody>{rows!.map((entry) => (
              <tr key={entry.ID}>
                <td className="ib-table__dim" data-label={t("admin.access.journal.when")}><TimeText iso={entry.At}>{formatListDateTime(entry.At)}</TimeText></td>
                <td data-label={t("admin.access.journal.who")}>{entry.ActorID ? who(entry.ActorID, entry.ActorName) : t("admin.access.journal.system")}</td>
                <td data-label={t("admin.access.journal.action")}>{t(`admin.access.action.${entry.Action.replace(".", "_")}`)}</td>
                <td data-label={t("admin.access.journal.subject")}>{entry.SubjectType === "group"
                  ? entry.SubjectID ? <Link href={`/access/groups/detail?id=${encodeURIComponent(entry.SubjectID)}`} className="hover:underline">{entry.SubjectName || entry.GroupName || entry.SubjectID.slice(0, 8)}</Link> : null
                  // An invitation has no account yet; its address is personal data, so it may be empty.
                  : entry.SubjectType === "invitation" ? entry.SubjectEmail || t("admin.access.journal.invitation")
                  : who(entry.SubjectID, entry.SubjectName)}</td>
                {/* An empty cell carries no label, so a phone card does not list it. */}
                <td data-label={entry.Role ? t("admin.access.journal.role") : undefined} className={entry.Role ? undefined : "max-md:hidden"}>{entry.Role && <>
                  <button type="button" className="text-left hover:underline" aria-label={t("admin.access.journal.filterBy", { name: roleCell(entry) })} onClick={() => setRole({ key: entry.Role, name: roleCell(entry) })}>{roleCell(entry)}</button>
                  <RightsChange added={entry.AddedRights ?? []} removed={entry.RemovedRights ?? []} />
                </>}</td>
                <td data-label={objectCell(entry) ? t("admin.access.journal.object") : undefined} className={objectCell(entry) ? undefined : "max-md:hidden"}>{objectCell(entry)}</td>
              </tr>
            ))}</tbody>
          )}
        </table>
      </TableWrap>
    </div>
  )
}

function Chip({ name, label, onClear }: { name: string; label: string; onClear: () => void }) {
  return (
    <div className="inline-flex h-8 max-w-full items-center gap-2 rounded-md border border-border bg-card px-3 text-sm">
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
