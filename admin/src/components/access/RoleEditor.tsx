"use client"
import { useT } from "@/i18n/useT"
import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Copy, Trash2 } from "lucide-react"
import { deleteRole, listGrants, listRoles, updateRole, type AccessRole, type Grant } from "@/api/access"
import { RightsPicker } from "@/components/access/RightsPicker"
import { ROLE_NAME_TAKEN, RoleWizard } from "@/components/access/RoleWizard"
import { NotFoundBlock } from "@/components/ErrorPage"
import type { FilterDef } from "@ui/table/filters"
import { IndexTable } from "@ui/table/IndexTable"
import { localPage, matchChoice, type LocalSpec } from "@ui/table/localList"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FieldLabel } from "@/components/ui/field-label"
import { Input } from "@/components/ui/input"
import { LoadError } from "@/components/ui/load-error"
import { PageHeader } from "@/components/ui/page-header"
import { PageMenu } from "@/components/ui/page-menu"
import { PageTabs, usePageTab } from "@/components/ui/page-tabs"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import Link from "next/link"
import { errorOr, localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { useAccess } from "@/lib/access"
import { fitsKind, roleName } from "@/lib/accessModel"
import { formatListDateTime } from "@/lib/locale"

const ROLE_IN_USE = 74206
const TABS = ["rights", "holders"] as const
const KEEP = ["key"]

/** The refusal to delete a role that is given says to how many. */
function inUse(err: unknown): string | null {
  const { code, body } = err as { code?: number; body?: { Status?: { Context?: Record<string, number> } } }
  const held = body?.Status?.Context
  return code === ROLE_IN_USE && held ? t("admin.access.roles.inUse", { people: held.people ?? 0, groups: held.groups ?? 0, objects: held.objects ?? 0, invitations: held.invitations ?? 0 }) : null
}
const crumb = () => ({ label: t("admin.nav.roles"), href: "/access" })

/** One role: its rights and who has it. */
export function RoleEditor({ roleKey }: { roleKey: string }) {
  const t = useT()
  const { reload: reloadAccess } = useAccess()
  const [roles, setRoles] = useState<AccessRole[] | null>(null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    listRoles().then((list) => { if (active) setRoles(list) }).catch((cause) => { if (active) setError({ cause }) })
    return () => { active = false }
  }, [reload])

  const source = roles?.find((r) => r.Key === roleKey)
  if (error) return <LoadError className="h-full" message={t("admin.access.roles.loadError")} error={error.cause} onRetry={() => { setError(null); setReload((n) => n + 1) }} />
  if (!roles) return <LoadingArea className="h-full" label={t("admin.loading")} />
  if (!source) return <div className="flex h-full flex-col"><PageHeader title={t("admin.nav.roles")} crumbs={[crumb()]} /><NotFoundBlock title={t("admin.access.roles.notFound")} /></div>
  return <RoleForm key={roleKey} source={source} onSaved={reloadAccess} />
}

const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x))

function RoleForm({ source, onSaved }: { source: AccessRole; onSaved: () => void }) {
  const t = useT()
  const router = useRouter()
  const { rights: catalogue, held, has, mine, act } = useAccess()
  const [tab, setTab] = usePageTab(TABS, KEEP)
  // What the form started from, moved forward by a save: the button works only for a change.
  const [kept, setBase] = useState(() => ({
    stored: source.Name,
    // Full access stores no rights: it is every right.
    rights: new Set(source.Builtin ? catalogue.map((r) => r.Right) : source.Rights) as ReadonlySet<string>,
  }))
  // A ready-made role is named in the language of the moment: only what the person typed is held.
  const base = { ...kept, name: roleName(source.Key, kept.stored) }
  const [edited, setName] = useState<string | null>(null)
  const name = edited ?? base.name
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(base.rights))
  const [busy, setBusy] = useState(false)
  const [nameError, setNameError] = useState("")
  const [copying, setCopying] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const canManage = has("roles.manage")
  const own = !!mine?.Own.some((g) => g.Role === source.Key)
  const readOnly = !canManage || source.Builtin || own || !!source.EventID
  const dirty = name !== base.name || !same(chosen, base.rights)
  const holding = { people: source.HoldersPeople, groups: source.HoldersGroups }
  const taken = holding.people + holding.groups > 0

  async function save() {
    if (!name.trim()) { setNameError(t("admin.access.roles.nameRequired")); return }
    setBusy(true)
    // A seeded name nobody changed goes back as it is stored.
    const stored = name === base.name ? base.stored : name.trim()
    try {
      await updateRole(source.Key, { Name: stored, Description: source.Description, Kind: source.Kind, Rights: catalogue.filter((r) => chosen.has(r.Right) && fitsKind(r, source.Kind)).map((r) => r.Right) })
      toast.success(t("admin.access.roles.saved"))
      setBase({ stored, rights: new Set(chosen) })
      setName(null)
      onSaved()
    } catch (err) {
      // A taken name belongs to its field; everything else is about the whole form.
      if ((err as { code?: number }).code === ROLE_NAME_TAKEN) setNameError(localizedError(err))
      else toast.error(errorOr(err, t("admin.access.saveError")))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setDeleteBusy(true)
    setDeleteError(null)
    try {
      await deleteRole(source.Key)
      toast.success(t("admin.access.roles.deleted"))
      onSaved()
      router.push("/access")
    } catch (err) {
      setDeleteError(inUse(err) ?? errorOr(err, t("admin.access.saveError")))
      setDeleteBusy(false)
    }
  }

  return (
    <div className="ib-index ib-show-title">
      <PageHeader onTitleLine="always" title={base.name} crumbs={[crumb(), { label: base.name }]}
        sub={[t("admin.access.roles.appliesTo", { kind: t(`admin.access.kind.${source.Kind}`) }), source.Builtin ? t("admin.access.roles.fixed") : own ? t("admin.access.roles.own") : ""].filter(Boolean).join(" · ")}
        actions={<>
          <PageMenu items={[
            canManage && !source.Builtin && { label: t("admin.access.roles.copy"), icon: Copy, onSelect: () => act("roles.manage", () => setCopying(true)) },
            !readOnly && !source.System && { label: t("admin.access.roles.delete"), icon: Trash2, danger: true, onSelect: () => act("roles.manage", () => { setDeleteError(null); setDeleting(true) }) },
          ]} />
          {!readOnly && tab === "rights" && <Button disabled={!dirty} onClick={() => act("roles.manage", () => void save())} busy={busy} busyLabel={t("busy.saving")}>{t("admin.access.roles.save")}</Button>}
        </>} />

      <PageTabs value={tab} onChange={setTab} label={t("admin.access.roles.tabs")} tabs={[
        { value: "rights", label: t("admin.access.tab.rights"), content: <>
          {!readOnly && <div className="mb-3 w-full max-w-sm shrink-0 space-y-1">
            <FieldLabel htmlFor="role-name" required>{t("admin.access.roles.name")}</FieldLabel>
            <Input id="role-name" value={name} maxLength={100} aria-invalid={!!nameError || undefined} aria-describedby={nameError ? "role-name-error" : undefined}
              onChange={(event) => { setName(event.target.value); setNameError("") }} />
            {nameError && <p id="role-name-error" role="alert" className="text-xs font-medium text-destructive">{nameError}</p>}
          </div>}
          <RightsPicker kind={source.Kind} catalogue={catalogue} chosen={chosen} held={held} readOnly={readOnly} onChange={setChosen} />
        </> },
        { value: "holders", label: t("admin.access.roles.holders"), content: <Holders roleKey={source.Key} elsewhere={taken} /> },
      ]} />

      {copying && <RoleWizard source={source} onClose={() => setCopying(false)} onCreated={(key) => { onSaved(); router.push(`/access/role?key=${encodeURIComponent(key)}`) }} />}
      <ConfirmDialog open={deleting} tone="danger" busy={deleteBusy} busyLabel={t("busy.deleting")} error={deleteError}
        title={t("admin.access.roles.deleteTitle", { name: base.name })} description={taken ? t("admin.access.roles.deleteHeldElsewhere", holding) : t("admin.access.roles.deleteBody")}
        disabled={taken} confirmLabel={t("admin.access.roles.delete")}
        onCancel={() => { if (!deleteBusy) setDeleting(false) }} onConfirm={() => void remove()} />
    </div>
  )
}

const HOLDER_COLUMNS = [{ key: "holder", width: 320 }, { key: "email", width: 280 }, { key: "type", width: 140 }, { key: "until", width: 180 }] as const
// The address is empty for who neither gives roles nor reads personal data.
const holderName = (holder: Grant) => holder.SubjectName || holder.SubjectEmail || holder.SubjectID.slice(0, 8)
const HOLDERS: LocalSpec<Grant> = {
  search: (holder) => `${holderName(holder)} ${holder.SubjectEmail}`,
  sort: { holder: holderName, email: (holder) => holder.SubjectEmail, type: (holder) => holder.SubjectType, until: (holder) => holder.ExpiresAt ?? "9999" },
  match: { type: (holder, cond) => matchChoice([holder.SubjectType], cond) },
}

/** Who has the role on everything; what is given on one event or module is seen there. */
function Holders({ roleKey, elsewhere }: { roleKey: string; elsewhere: boolean }) {
  const t = useT()
  const defs = useMemo<FilterDef[]>(() => [{ key: "type", label: t("admin.access.roles.holderType"), type: "choice", ops: ["in"], options: ["user", "group"].map((type) => ({ value: type, label: t(`admin.access.subject.${type}`) })) }], [t])
  const list = useIndexList<Grant>({
    table: "admin.role.holders", scope: roleKey, columns: HOLDER_COLUMNS, identity: "holder", defs, defaultSort: { key: "holder", dir: "asc" }, rowId: (holder) => holder.ID,
    fetch: async (query) => localPage((await listGrants()).filter((grant) => grant.Role === roleKey), query, HOLDERS),
  })
  const columns: ColumnDef<Grant>[] = [
    { key: "holder", label: t("admin.access.roles.holder"), sort: "holder", width: 320, cell: (holder) => <Link href={holder.SubjectType === "group" ? `/access/groups/detail?id=${encodeURIComponent(holder.SubjectID)}` : `/users/detail?id=${encodeURIComponent(holder.SubjectID)}`} aria-label={holderName(holder) === holder.SubjectEmail ? holder.SubjectEmail : undefined} className="ib-table__name block py-1 hover:underline">{holderName(holder) === holder.SubjectEmail ? "—" : holderName(holder)}</Link> },
    { key: "email", label: t("admin.users.col.email"), sort: "email", width: 280, dim: true, cell: (holder) => holder.SubjectEmail || "—" },
    { key: "type", label: t("admin.access.roles.holderType"), sort: "type", width: 140, dim: true, cell: (holder) => t(`admin.access.subject.${holder.SubjectType}`) },
    { key: "until", label: t("admin.access.grants.until"), sort: "until", width: 180, dim: true, cell: (holder) => holder.ExpiresAt ? <time dateTime={holder.ExpiresAt}>{formatListDateTime(holder.ExpiresAt)}</time> : t("admin.access.grants.noEnd") },
  ]
  return <IndexTable bare list={list} columns={columns} identity="holder" title={t("admin.access.roles.holders")} rowId={(holder) => holder.ID} rowLabel={holderName} defs={defs}
    searchLabel={t("admin.users.search")} emptyLabel={t("admin.users.notFound")} emptyInitialLabel={t(elsewhere ? "admin.access.roles.heldElsewhere" : "admin.access.roles.noHolders")} errorLabel={t("admin.access.grants.loadError")} actionsLabel={t("admin.users.col.actions")} />
}
