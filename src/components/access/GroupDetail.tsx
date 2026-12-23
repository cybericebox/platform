"use client"
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { addMember, archiveGroup, getGroup, listGroupGrants, removeMember, updateGroup, type GroupDetail as Detail, type GroupGrant, type GroupMember } from "@/api/access"
import { getEvent } from "@/api/events/catalog"
import { GrantsSection, type GrantRow } from "@/components/access/GrantsSection"
import { GroupDialog } from "@/components/access/GroupDialog"
import { TableState, TableWrap, Th } from "@/components/common/DsTable"
import { NotFoundBlock } from "@/components/ErrorPage"
import { UserPicker, type PickedUser } from "@/components/notifications/broadcast/UserPicker"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { LoadError } from "@/components/ui/load-error"
import { PageHeader } from "@/components/ui/page-header"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { overloadOr } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { useAccess } from "@/lib/access"
import { useRole } from "@/lib/useRole"

const crumb = () => ({ label: t("admin.nav.groups"), href: "/access/groups" })
const memberName = (m: GroupMember) => `${m.FirstName ?? ""} ${m.LastName ?? ""}`.trim() || m.Email

export function GroupDetail({ groupID }: { groupID: string }) {
  const router = useRouter()
  const { me } = useRole()
  const { has } = useAccess()
  const [group, setGroup] = useState<Detail | null>(null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)
  const [grants, setGrants] = useState<GrantRow[] | null>(null)
  const [grantsError, setGrantsError] = useState<unknown>(null)
  const [grantsReload, setGrantsReload] = useState(0)
  const [dialog, setDialog] = useState<"rename" | "add" | "archive" | null>(null)
  const [removing, setRemoving] = useState<GroupMember | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    getGroup(groupID).then((value) => { if (active) { setGroup(value); setError(null) } }).catch((cause) => { if (active) setError({ cause }) })
    return () => { active = false }
  }, [groupID, reload])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const list: GroupGrant[] = await listGroupGrants(groupID)
        // The answer names events by id only.
        const ids = [...new Set(list.flatMap((g) => g.EventID ? [g.EventID] : []))]
        const names = new Map(await Promise.all(ids.map(async (id) => [id, await getEvent(id).then((e) => e.Name).catch(() => "")] as const)))
        if (active) { setGrants(list.map((g) => ({ ID: g.ID, Role: g.Role, EventID: g.EventID, ModuleID: null, ObjectName: g.EventID ? names.get(g.EventID) ?? "" : "", ExpiresAt: g.ExpiresAt }))); setGrantsError(null) }
      } catch (cause) {
        if (active) setGrantsError(cause)
      }
    })()
    return () => { active = false }
  }, [groupID, grantsReload])

  const refresh = useCallback(() => setReload((n) => n + 1), [])

  async function run(work: () => Promise<unknown>, done: string, after: () => void) {
    setBusy(true)
    setActionError(null)
    try {
      await work()
      toast.success(done)
      setDialog(null)
      setRemoving(null)
      after()
    } catch (err) {
      setActionError(overloadOr(err, t("admin.access.saveError")))
    } finally {
      setBusy(false)
    }
  }
  const open = (next: "rename" | "add" | "archive") => { setActionError(null); setDialog(next) }

  if (error && !group) {
    const missing = (error.cause as { status?: number } | null)?.status === 404
    return missing ? <div className="flex h-full flex-col"><PageHeader title={t("admin.nav.groups")} crumbs={[crumb()]} /><NotFoundBlock title={t("admin.access.groups.notFound")} /></div>
      : <LoadError className="h-full" message={t("admin.access.groups.loadError")} error={error.cause} onRetry={() => { setError(null); refresh() }} />
  }
  if (!group) return <LoadingArea className="h-full" label={t("admin.loading")} />

  const members = group.Members ?? []
  // Nobody changes their own rights: a group one is in is changed by someone else.
  const own = members.some((m) => m.UserID === me?.ID)
  const canManage = has("groups.manage") && !own

  return (
    <div className="space-y-6">
      {/* the wrapper keeps the page's own gap under the header */}
      <div>
        <PageHeader onTitleLine title={group.Name} crumbs={[crumb(), { label: group.Name }]} sub={own ? t("admin.access.groups.own") : group.Description || undefined}
          actions={canManage ? <>
            <Button variant="outline" onClick={() => open("rename")}>{t("admin.access.groups.rename")}</Button>
            <Button variant="outline" onClick={() => open("archive")}>{t("admin.access.groups.archive")}</Button>
          </> : undefined} />
      </div>

      <section aria-labelledby="group-members" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="group-members" className="text-base font-semibold text-foreground">{t("admin.access.groups.members")}</h2>
          {canManage && <Button variant="outline" size="sm" onClick={() => open("add")}>{t("admin.access.groups.addMember")}</Button>}
        </div>
        <TableWrap label={t("admin.access.groups.members")} rows={3}>
          <table aria-labelledby="group-members" className="ib-table ib-table--cards">
            <thead><tr><Th>{t("admin.users.col.user")}</Th><Th>{t("admin.users.col.email")}</Th><Th className="ib-table__actions"><span className="sr-only">{t("admin.users.col.actions")}</span></Th></tr></thead>
            {members.length === 0 ? <TableState colSpan={3} kind="empty" message={t("admin.access.groups.noMembers")} /> : (
              <tbody>{members.map((member) => (
                <tr key={member.UserID}>
                  <td className="ib-table__primary"><Link href={`/users/detail?id=${encodeURIComponent(member.UserID)}`} className="ib-table__name block py-1 hover:underline">{memberName(member)}</Link></td>
                  <td className="ib-table__dim" data-label={t("admin.users.col.email")}>{member.Email}</td>
                  <td className="ib-table__actions">{canManage && <Button variant="outline" size="sm" onClick={() => { setActionError(null); setRemoving(member) }}>{t("admin.access.groups.remove")}</Button>}</td>
                </tr>
              ))}</tbody>
            )}
          </table>
        </TableWrap>
      </section>

      <GrantsSection headingID="group-roles" subject={{ type: "group", id: groupID }} rows={grants} error={grantsError} ownID={own}
        onRetry={() => { setGrantsError(null); setGrantsReload((n) => n + 1) }} onChanged={() => setGrantsReload((n) => n + 1)} />

      {dialog === "rename" && <GroupDialog title={t("admin.access.groups.rename")} submitLabel={t("admin.access.groups.save")} busyLabel={t("busy.saving")}
        initial={group} onClose={() => setDialog(null)} onSubmit={async (values) => { await updateGroup(groupID, values); setDialog(null); refresh() }} />}
      {dialog === "add" && <AddMembersDialog taken={new Set(members.map((m) => m.UserID))} busy={busy} error={actionError} onClose={() => setDialog(null)}
        onAdd={(users) => void run(async () => { for (const user of users) await addMember(groupID, user.id) }, t("admin.access.groups.added"), refresh)} />}
      <ConfirmDialog open={dialog === "archive"} tone="danger" busy={busy} busyLabel={t("busy.archiving")} error={actionError}
        title={t("admin.access.groups.archiveTitle", { name: group.Name })} description={t("admin.access.groups.archiveBody")} confirmLabel={t("admin.access.groups.archive")}
        onCancel={() => { if (!busy) setDialog(null) }} onConfirm={() => void run(() => archiveGroup(groupID), t("admin.access.groups.archived"), () => router.push("/access/groups"))} />
      <ConfirmDialog open={removing !== null} tone="danger" busy={busy} busyLabel={t("busy.removing")} error={actionError}
        title={removing ? t("admin.access.groups.removeTitle", { name: memberName(removing) }) : ""} description={t("admin.access.groups.removeBody")} confirmLabel={t("admin.access.groups.remove")}
        onCancel={() => { if (!busy) setRemoving(null) }} onConfirm={() => removing && void run(() => removeMember(groupID, removing.UserID), t("admin.access.groups.removed"), refresh)} />
    </div>
  )
}

function AddMembersDialog({ taken, busy, error, onClose, onAdd }: { taken: ReadonlySet<string>; busy: boolean; error: string | null; onClose: () => void; onAdd: (users: PickedUser[]) => void }) {
  const [picked, setPicked] = useState<PickedUser[]>([])
  const fresh = picked.filter((user) => !taken.has(user.id))
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose() }}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{t("admin.access.groups.addMember")}</DialogTitle></DialogHeader>
        <UserPicker value={picked} onChange={setPicked} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("confirm.cancel")}</Button>
          <Button disabled={fresh.length === 0} busy={busy} busyLabel={t("busy.adding")} onClick={() => onAdd(fresh)}>{t("admin.access.groups.add")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
