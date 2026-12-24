"use client"
import { useT } from "@/i18n/useT"
import { useState } from "react"
import Link from "next/link"
import { giveRole, takeGrant } from "@/api/access"
import { TableState, TableWrap, Th } from "@/components/common/DsTable"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { SelectMenu } from "@/components/ui/select-menu"
import { toast } from "@/components/ui/toast"
import { errorOr, localizedError } from "@/i18n/apiError"
import { useAccess } from "@/lib/access"
import { givenOnEverything, mayGive, roleName, sortRoles } from "@/lib/accessModel"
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

/** The roles of a person or a group: what each acts on, until when, and giving and taking. */
export function GrantsSection({ headingID, subject, rows, error, onRetry, onChanged, ownID }: {
  headingID: string
  subject: { type: "user" | "group"; id: string }
  /** null while loading. */
  rows: GrantRow[] | null
  error: unknown
  onRetry: () => void
  onChanged: () => void
  /** The signed-in person's own card or group: nobody changes their own rights. */
  ownID?: boolean
}) {
  const t = useT()
  const { has, held, rights, roles, act } = useAccess()
  const canGrant = has("roles.grant") && !ownID
  const person = subject.type === "user"
  const [adding, setAdding] = useState(false)
  const [taking, setTaking] = useState<GrantRow | null>(null)
  const [busy, setBusy] = useState(false)
  const [takeError, setTakeError] = useState<string | null>(null)

  async function take() {
    if (!taking) return
    setBusy(true)
    setTakeError(null)
    try {
      await takeGrant(taking.ID, taking.EventID, taking.ModuleID)
      toast.success(t("admin.access.grants.taken"))
      setTaking(null)
      onChanged()
    } catch (err) {
      setTakeError(errorOr(err, t("admin.access.saveError")))
    } finally {
      setBusy(false)
    }
  }

  const objectCell = (row: GrantRow) => row.EventID
    ? <Link href={`/events/detail?id=${encodeURIComponent(row.EventID)}`} className="hover:underline">{row.ObjectName || t("admin.access.kind.event")}</Link>
    : row.ModuleID ? row.ObjectName || t("admin.access.kind.module") : t("admin.access.kind.platform")

  const state = error && !rows ? "error" : !rows ? "loading" : rows.length === 0 ? "empty" : null
  const columns = person ? 5 : 4

  return (
    <section aria-labelledby={headingID} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id={headingID} className="text-base font-semibold text-foreground">{t("admin.nav.roles")}</h2>
        {canGrant && <Button variant="outline" size="sm" onClick={() => act("roles.grant", () => setAdding(true))}>{t("admin.access.grants.add")}</Button>}
      </div>
      <TableWrap label={t("admin.nav.roles")} rows={3}>
        <table aria-labelledby={headingID} className="ib-table ib-table--cards">
          <thead><tr>
            <Th>{t("admin.access.grants.role")}</Th><Th>{t("admin.access.grants.object")}</Th><Th>{t("admin.access.grants.until")}</Th>
            {person && <Th>{t("admin.access.grants.via")}</Th>}
            <Th className="ib-table__actions"><span className="sr-only">{t("admin.users.col.actions")}</span></Th>
          </tr></thead>
          {state ? <TableState colSpan={columns} kind={state} message={t(state === "error" ? "admin.access.grants.loadError" : "admin.access.grants.empty")} error={error} onRetry={onRetry} /> : (
            <tbody>{rows!.map((row) => (
              <tr key={row.ID}>
                <td className="ib-table__primary"><span className="ib-table__name">{roleName(row.Role, roles.find((r) => r.Key === row.Role)?.Name ?? row.RoleName)}</span></td>
                <td data-label={t("admin.access.grants.object")}>{objectCell(row)}</td>
                <td className="ib-table__dim" data-label={t("admin.access.grants.until")}>{row.ExpiresAt ? <time dateTime={row.ExpiresAt}>{formatListDateTime(row.ExpiresAt)}</time> : t("admin.access.grants.noEnd")}</td>
                {person && <td data-label={row.GroupID ? t("admin.access.grants.via") : undefined} className={row.GroupID ? undefined : "max-md:hidden"}>{row.GroupID && <Link href={`/access/groups/detail?id=${encodeURIComponent(row.GroupID)}`} className="hover:underline">{row.GroupName}</Link>}</td>}
                <td className="ib-table__actions">{canGrant && !(person && row.GroupID) && <Button variant="outline" size="sm" onClick={() => act("roles.grant", () => { setTakeError(null); setTaking(row) })}>{t("admin.access.grants.take")}</Button>}</td>
              </tr>
            ))}</tbody>
          )}
        </table>
      </TableWrap>

      {adding && <GrantRoleDialog subject={subject} roles={roles.filter((r) => givenOnEverything(r) && mayGive(r, held, rights))}
        onClose={() => setAdding(false)} onGiven={() => { setAdding(false); onChanged() }} />}

      <ConfirmDialog open={taking !== null} tone="danger" busy={busy} busyLabel={t("busy.removing")} error={takeError}
        title={taking ? t("admin.access.grants.takeTitle", { role: roleName(taking.Role, taking.RoleName) }) : ""}
        description={t("admin.access.grants.takeBody")} confirmLabel={t("admin.access.grants.take")}
        onCancel={() => { if (!busy) setTaking(null) }} onConfirm={() => void take()} />
    </section>
  )
}

const END_IN_PAST = 24217

function GrantRoleDialog({ subject, roles, onClose, onGiven }: {
  subject: { type: "user" | "group"; id: string }
  roles: ReturnType<typeof useAccess>["roles"]
  onClose: () => void
  onGiven: () => void
}) {
  const t = useT()
  const [role, setRole] = useState("")
  const [until, setUntil] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [untilError, setUntilError] = useState("")

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!role || busy) return
    if (until && new Date(until).getTime() <= Date.now()) { setUntilError(t("admin.access.grants.untilPast")); return }
    setBusy(true)
    setError(null)
    try {
      await giveRole({ SubjectType: subject.type, SubjectID: subject.id, Role: role, ExpiresAt: until ? new Date(until).toISOString() : null })
      toast.success(t("admin.access.grants.given"))
      onGiven()
    } catch (err) {
      if ((err as { code?: number }).code === END_IN_PAST) setUntilError(localizedError(err))
      else setError(errorOr(err, t("admin.access.saveError")))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose() }}>
      <DialogContent className="max-w-md" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{t("admin.access.grants.add")}</DialogTitle></DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="grid gap-4">
          <div className="space-y-1.5">
            <span className="block text-sm font-medium">{t("admin.access.grants.role")}</span>
            <SelectMenu ariaLabel={t("admin.access.grants.role")} value={role} onChange={setRole} disabled={busy} className="w-full" placeholder={t("admin.access.grants.choose")}
              options={sortRoles(roles)
                .map((r) => ({ value: r.Key, label: roleName(r.Key, r.Name), group: t(`admin.access.scope.${r.Kind}`) }))} />
          </div>
          <div className="space-y-1.5">
            <span className="block text-sm font-medium">{t("admin.access.grants.until")}</span>
            <DateTimePicker value={until} onChange={(value) => { setUntil(value); setUntilError("") }} allowClear disabled={busy} aria-label={t("admin.access.grants.until")}
              aria-invalid={!!untilError || undefined} aria-describedby={untilError ? "grant-until-error" : undefined} />
            {untilError && <p id="grant-until-error" role="alert" className="text-xs font-medium text-destructive">{untilError}</p>}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("confirm.cancel")}</Button>
            <Button type="submit" disabled={!role} busy={busy} busyLabel={t("busy.adding")}>{t("admin.access.grants.give")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
