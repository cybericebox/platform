"use client"
import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Archive, Pencil, Plus } from "lucide-react"
import { addMember, archiveGroup, getGroup, removeMember, updateGroup, type GroupDetail as Detail, type GroupMember } from "@/api/access"
import { GrantsTable } from "@/components/access/GrantsTable"
import { GroupDialog } from "@/components/access/GroupDialog"
import { NotFoundBlock } from "@/components/ErrorPage"
import { UserPicker, type PickedUser } from "@/components/notifications/broadcast/UserPicker"
import { IndexTable } from "@ui/table/IndexTable"
import type { FilterDef } from "@ui/table/filters"
import { localPage, matchDate, type LocalSpec } from "@ui/table/localList"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import { Button, dangerIconClass } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { LoadError } from "@/components/ui/load-error"
import { PageHeader } from "@/components/ui/page-header"
import { PageMenu } from "@/components/ui/page-menu"
import { PageTabs, usePageTab } from "@/components/ui/page-tabs"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { PersonRow, personName } from "@/components/users/PersonRow"
import { errorOr } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { useAccess } from "@/lib/access"
import { formatListDateTime } from "@/lib/locale"
import { useCachedState } from "@/lib/pageCache"
import { useRole } from "@/lib/useRole"

const crumb = () => ({ label: t("admin.nav.groups"), href: "/access/groups" })
const TABS = ["members", "rights"] as const
const KEEP = ["id"]

/** One group: who is in it and what it may do. */
export function GroupDetail({ groupID }: { groupID: string }) {
  const t = useT()
  const router = useRouter()
  const { me } = useRole()
  const { has, act } = useAccess()
  const [group, setGroup] = useCachedState<Detail | null>(`group:${groupID}`, null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)
  const [tab, setTab] = usePageTab(TABS, KEEP)
  const [dialog, setDialog] = useState<"rename" | "add" | "archive" | "grant" | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    getGroup(groupID).then((value) => { if (active) { setGroup(value); setError(null) } }).catch((cause) => { if (active) setError({ cause }) })
    return () => { active = false }
  }, [groupID, reload, setGroup])
  const refresh = useCallback(() => setReload((n) => n + 1), [])

  async function run(work: () => Promise<unknown>, done: string, after: () => void) {
    setBusy(true)
    setActionError(null)
    try {
      await work()
      toast.success(done)
      setDialog(null)
      after()
    } catch (err) {
      setActionError(errorOr(err, t("admin.access.saveError")))
    } finally {
      setBusy(false)
    }
  }
  const open = (right: string, next: "rename" | "add" | "archive" | "grant") => act(right, () => { setActionError(null); setDialog(next) })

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
  const canGrant = has("roles.grant") && !own

  return (
    <div className="ib-index ib-show-title">
      <PageHeader onTitleLine="always" title={group.Name} crumbs={[crumb(), { label: group.Name }]} sub={own ? t("admin.access.groups.own") : group.Description || undefined}
        actions={canManage || canGrant ? <>
          <PageMenu items={[
            canManage && { label: t("admin.access.groups.rename"), icon: Pencil, onSelect: () => open("groups.manage", "rename") },
            canManage && { label: t("admin.access.groups.archive"), icon: Archive, danger: true, onSelect: () => open("groups.manage", "archive") },
          ]} />
          {tab === "members" ? canManage && <Button onClick={() => open("groups.manage", "add")}><Plus aria-hidden="true" className="h-4 w-4" />{t("admin.access.groups.addMember")}</Button>
            : canGrant && <Button onClick={() => open("roles.grant", "grant")}><Plus aria-hidden="true" className="h-4 w-4" />{t("admin.access.grants.add")}</Button>}
        </> : undefined} />
      <PageTabs value={tab} onChange={setTab} label={t("admin.access.groups.tabs")} tabs={[
        { value: "members", label: t("admin.access.groups.members"), content: <Members key={reload} groupID={groupID} canManage={canManage} onChanged={refresh} onAdd={() => open("groups.manage", "add")} /> },
        { value: "rights", label: t("admin.access.tab.rights"), content: <GrantsTable subject={{ type: "group", id: groupID }} own={own} adding={dialog === "grant"} onAdding={(next) => setDialog(next ? "grant" : null)} /> },
      ]} />

      {dialog === "rename" && <GroupDialog title={t("admin.access.groups.renameTitle")} submitLabel={t("admin.access.groups.save")} busyLabel={t("busy.saving")}
        initial={group} onClose={() => setDialog(null)} onSubmit={async (values) => { await updateGroup(groupID, values); setDialog(null); refresh() }} />}
      {dialog === "add" && <AddMembersDialog taken={new Set(members.map((m) => m.UserID))} busy={busy} error={actionError} onClose={() => setDialog(null)}
        onAdd={(users) => void run(async () => { for (const user of users) await addMember(groupID, user.id) }, t("admin.access.groups.added"), refresh)} />}
      <ConfirmDialog open={dialog === "archive"} tone="danger" busy={busy} busyLabel={t("busy.archiving")} error={actionError}
        title={t("admin.access.groups.archiveTitle", { name: group.Name })} description={t("admin.access.groups.archiveBody")} confirmLabel={t("admin.access.groups.archive")}
        onCancel={() => { if (!busy) setDialog(null) }} onConfirm={() => void run(() => archiveGroup(groupID), t("admin.access.groups.archived"), () => router.push("/access/groups"))} />
    </div>
  )
}

const MEMBER_COLUMNS = [{ key: "name", width: 300 }, { key: "email", width: 300 }, { key: "added", width: 180 }] as const
const asPerson = (m: GroupMember) => ({ ID: m.UserID, FirstName: m.FirstName, LastName: m.LastName, Email: m.Email })
const MEMBERS: LocalSpec<GroupMember> = {
  search: (m) => `${m.FirstName} ${m.LastName} ${m.Email}`,
  sort: { name: (m) => personName(asPerson(m)), email: (m) => m.Email, added: (m) => m.AddedAt },
  match: { added: (m, cond) => matchDate(m.AddedAt, cond) },
}

function Members({ groupID, canManage, onChanged, onAdd }: { groupID: string; canManage: boolean; onChanged: () => void; onAdd: () => void }) {
  const t = useT()
  const { act } = useAccess()
  const [removing, setRemoving] = useState<GroupMember | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const defs = useMemo<FilterDef[]>(() => [{ key: "added", label: t("admin.access.groups.addedAt"), type: "date" }], [t])
  const list = useIndexList<GroupMember>({
    table: "admin.group.members", scope: groupID, columns: MEMBER_COLUMNS, identity: "name", defs, defaultSort: { key: "name", dir: "asc" }, rowId: (m) => m.UserID,
    fetch: async (query) => localPage((await getGroup(groupID)).Members ?? [], query, MEMBERS),
  })
  const columns: ColumnDef<GroupMember>[] = [
    { key: "name", label: t("admin.users.col.user"), sort: "name", width: 300, cell: (m) => <PersonRow link size="sm" email={false} person={asPerson(m)} /> },
    { key: "email", label: t("admin.users.col.email"), sort: "email", width: 300, dim: true, cell: (m) => <span data-overflow-tip={m.Email} className="block truncate">{m.Email}</span> },
    { key: "added", label: t("admin.access.groups.addedAt"), sort: "added", firstDesc: true, width: 180, dim: true, cell: (m) => <time dateTime={m.AddedAt}>{formatListDateTime(m.AddedAt)}</time> },
  ]
  async function remove() {
    if (!removing) return
    setBusy(true)
    setError(null)
    try {
      await removeMember(groupID, removing.UserID)
      toast.success(t("admin.access.groups.removed"))
      setRemoving(null)
      onChanged()
    } catch (err) {
      setError(errorOr(err, t("admin.access.saveError")))
    } finally {
      setBusy(false)
    }
  }
  return <>
    <IndexTable bare list={list} columns={columns} identity="name" title={t("admin.access.groups.members")} rowId={(m) => m.UserID} rowLabel={(m) => personName(asPerson(m))} defs={defs}
      searchLabel={t("admin.users.search")} emptyLabel={t("admin.users.notFound")} emptyInitialLabel={t("admin.access.groups.noMembers")} errorLabel={t("admin.access.groups.loadError")} actionsLabel={t("admin.users.col.actions")}
      emptyAction={canManage && <Button type="button" onClick={onAdd}><Plus aria-hidden="true" className="h-4 w-4" />{t("admin.access.groups.addMember")}</Button>}
      rowActions={canManage ? (m) => <Button variant="outline" className={dangerIconClass} onClick={() => act("groups.manage", () => { setError(null); setRemoving(m) })}>{t("admin.access.groups.remove")}</Button> : undefined} />
    <ConfirmDialog open={removing !== null} tone="danger" busy={busy} busyLabel={t("busy.removing")} error={error}
      title={removing ? t("admin.access.groups.removeTitle", { name: personName(asPerson(removing)) }) : ""} description={t("admin.access.groups.removeBody")} confirmLabel={t("admin.access.groups.remove")}
      onCancel={() => { if (!busy) setRemoving(null) }} onConfirm={() => void remove()} />
  </>
}

function AddMembersDialog({ taken, busy, error, onClose, onAdd }: { taken: ReadonlySet<string>; busy: boolean; error: string | null; onClose: () => void; onAdd: (users: PickedUser[]) => void }) {
  const t = useT()
  const [picked, setPicked] = useState<PickedUser[]>([])
  const fresh = picked.filter((user) => !taken.has(user.id))
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose() }}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{t("admin.access.groups.addMember")}</DialogTitle></DialogHeader>
        <UserPicker side="top" value={picked} onChange={setPicked} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("confirm.cancel")}</Button>
          <Button disabled={fresh.length === 0} busy={busy} busyLabel={t("busy.adding")} onClick={() => onAdd(fresh)}>{t("admin.access.groups.add")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
