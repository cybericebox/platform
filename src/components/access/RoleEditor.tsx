"use client"
import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { MoreHorizontal } from "lucide-react"
import { createRole, deleteRole, listGrants, listRoles, updateRole, type AccessRole, type Grant, type RoleKind } from "@/api/access"
import { RightsPicker } from "@/components/access/RightsPicker"
import { TableState, TableWrap, Th } from "@/components/common/DsTable"
import { NotFoundBlock } from "@/components/ErrorPage"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { LoadError } from "@/components/ui/load-error"
import { PageHeader } from "@/components/ui/page-header"
import { SelectMenu } from "@/components/ui/select-menu"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { SECOND_FACTOR_NEEDED } from "@/lib/secondFactorNeeded"
import { errorOr, localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { useAccess } from "@/lib/access"
import { fitsKind, roleName } from "@/lib/accessModel"
import { formatListDateTime } from "@/lib/locale"

const KINDS: RoleKind[] = ["platform", "event", "module"]
const ROLE_NAME_TAKEN = 44203
const ROLE_IN_USE = 74206

/** The refusal to delete a role that is given says to how many. */
function inUse(err: unknown): string | null {
  const { code, body } = err as { code?: number; body?: { Status?: { Context?: Record<string, number> } } }
  const held = body?.Status?.Context
  return code === ROLE_IN_USE && held ? t("admin.access.roles.inUse", { people: held.people ?? 0, groups: held.groups ?? 0, objects: held.objects ?? 0, invitations: held.invitations ?? 0 }) : null
}
const crumb = () => ({ label: t("admin.nav.roles"), href: "/access" })

/** One role: its name and rights. `mode` «new» composes one, «copy» starts from another. */
export function RoleEditor({ roleKey, mode }: { roleKey: string; mode: "edit" | "new" | "copy" }) {
  const t = useT()
  const { rights, held, has, mine, reload: reloadAccess } = useAccess()
  const router = useRouter()
  const [roles, setRoles] = useState<AccessRole[] | null>(null)
  const [grants, setGrants] = useState<Grant[] | null>(null)
  const [grantsError, setGrantsError] = useState<unknown>(null)
  const [grantsReload, setGrantsReload] = useState(0)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    listRoles().then((list) => { if (active) setRoles(list) }).catch((cause) => { if (active) setError({ cause }) })
    return () => { active = false }
  }, [reload])

  useEffect(() => {
    let active = true
    listGrants().then((list) => { if (active) { setGrants(list); setGrantsError(null) } }).catch((cause) => { if (active) setGrantsError(cause) })
    return () => { active = false }
  }, [grantsReload])

  const source = roles?.find((r) => r.Key === roleKey)
  if (error) return <LoadError className="h-full" message={t("admin.access.roles.loadError")} error={error.cause} onRetry={() => { setError(null); setReload((n) => n + 1) }} />
  if (!roles) return <LoadingArea className="h-full" label={t("admin.loading")} />
  if (mode !== "new" && !source) return <div className="flex h-full flex-col"><PageHeader title={t("admin.nav.roles")} crumbs={[crumb()]} /><NotFoundBlock title={t("admin.access.roles.notFound")} /></div>

  return <RoleForm key={`${mode}:${roleKey}`} mode={mode} source={source} holders={grants?.filter((g) => g.Role === roleKey) ?? null} holdersError={grantsError} onRetryHolders={() => { setGrantsError(null); setGrantsReload((n) => n + 1) }}
    catalogue={rights} held={held} canManage={has("roles.manage")} own={!!mine?.Own.some((g) => g.Role === roleKey)}
    onSaved={(key) => { reloadAccess(); if (key !== roleKey) router.replace(`/access/role?key=${encodeURIComponent(key)}`) }}
    onDeleted={() => { reloadAccess(); router.push("/access") }} />
}

type Catalogue = ReturnType<typeof useAccess>["rights"]

const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x))

function RoleForm({ mode, source, holders, holdersError, onRetryHolders, catalogue, held, canManage, own, onSaved, onDeleted }: {
  mode: "edit" | "new" | "copy"
  source?: AccessRole
  /** null while loading. */
  holders: Grant[] | null
  holdersError: unknown
  onRetryHolders: () => void
  catalogue: Catalogue
  held: ReadonlySet<string>
  canManage: boolean
  own: boolean
  onSaved: (key: string) => void
  onDeleted: () => void
}) {
  const t = useT()
  const creating = mode !== "edit"
  const { act } = useAccess()
  const router = useRouter()
  // What the form started from, moved forward by a save: the button works only for a change.
  const [base, setBase] = useState(() => ({
    name: mode === "copy" && source ? t("admin.access.roles.copyName", { name: roleName(source.Key, source.Name) }) : mode === "edit" && source ? roleName(source.Key, source.Name) : "",
    stored: source?.Name ?? "",
    // Full access stores no rights: it is every right.
    rights: new Set(source?.Builtin ? catalogue.map((r) => r.Right) : source?.Rights ?? []) as ReadonlySet<string>,
  }))
  const [name, setName] = useState(base.name)
  const [kind, setKind] = useState<RoleKind>(source?.Kind ?? "platform")
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(base.rights))
  const [busy, setBusy] = useState(false)
  const [nameError, setNameError] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const readOnly = !canManage || (!creating && (!!source?.Builtin || own || !!source?.EventID))
  const dirty = mode === "copy" || name !== base.name || !same(chosen, base.rights)
  const canCopy = !creating && canManage && !source?.Builtin
  const canDelete = !creating && !readOnly && !source?.System

  async function save() {
    if (!name.trim()) { setNameError(t("admin.access.roles.nameRequired")); return }
    setBusy(true)
    // A seeded name nobody changed goes back as it is stored.
    const stored = !creating && name === base.name ? base.stored : name.trim()
    const body = { Name: stored, Description: source?.Description ?? "", Kind: kind, Rights: catalogue.filter((r) => chosen.has(r.Right) && fitsKind(r, kind)).map((r) => r.Right) }
    try {
      const saved = creating || !source ? await createRole(body) : await updateRole(source.Key, body)
      toast.success(t("admin.access.roles.saved"))
      setBase({ name, stored, rights: new Set(chosen) })
      onSaved(saved.Key)
    } catch (err) {
      // A taken name belongs to its field; everything else is about the whole form.
      if ((err as { code?: number }).code === ROLE_NAME_TAKEN) setNameError(localizedError(err))
      else toast.error(errorOr(err, t("admin.access.saveError")))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!source) return
    setDeleteBusy(true)
    setDeleteError(null)
    try {
      await deleteRole(source.Key)
      toast.success(t("admin.access.roles.deleted"))
      onDeleted()
    } catch (err) {
      setDeleteError(inUse(err) ?? errorOr(err, t("admin.access.saveError")))
      setDeleteBusy(false)
    }
  }

  const title = creating ? t("admin.access.roles.newTitle") : base.name
  const holderNames = (holders ?? []).map(holderName).join(", ")
  const saveButton = (className: string) => !readOnly && (
    <Button className={className} disabled={!dirty} onClick={() => act("roles.manage", () => void save())} busy={busy} busyLabel={t("busy.saving")}>{t("admin.access.roles.save")}</Button>
  )
  // The counts cover every object; the list only the grants on everything.
  const holding = creating || !source ? { people: 0, groups: 0 } : { people: source.HoldersPeople, groups: source.HoldersGroups }
  const taken = holding.people + holding.groups > 0 || !!holders?.length

  return (
    <div className="space-y-6">
      <PageHeader onTitleLine="always" title={title} crumbs={[crumb(), { label: title }]}
        sub={creating ? undefined : [t("admin.access.roles.appliesTo", { kind: t(`admin.access.kind.${kind}`) }),
          source?.Builtin ? t("admin.access.roles.fixed") : own ? t("admin.access.roles.own") : ""].filter(Boolean).join(" · ")}
        actions={canCopy || canDelete || !readOnly ? <>
          {(canCopy || canDelete) && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button type="button" variant="outline" size="icon" className="!w-10" aria-label={t("admin.access.roles.actions")}><MoreHorizontal aria-hidden="true" className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canCopy && <DropdownMenuItem onSelect={() => act("roles.manage", () => router.push(`/access/role?copy=${encodeURIComponent(source!.Key)}`))}>{t("admin.access.roles.copy")}</DropdownMenuItem>}
              {canDelete && <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => act("roles.manage", () => { setDeleteError(null); setDeleting(true) })}>{t("admin.access.roles.delete")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>}
          {saveButton("max-md:hidden")}
        </> : undefined} />

      {(creating || !readOnly) && <div className="flex flex-wrap items-start gap-4">
        {!readOnly && <div className="w-full max-w-sm space-y-1.5">
          <label htmlFor="role-name" className="block text-sm font-medium">{t("admin.access.roles.name")}</label>
          <Input id="role-name" value={source?.Builtin && !creating ? roleName(source.Key, source.Name) : name} maxLength={100} aria-invalid={!!nameError || undefined} aria-describedby={nameError ? "role-name-error" : undefined}
            onChange={(event) => { setName(event.target.value); setNameError("") }} />
          {nameError && <p id="role-name-error" role="alert" className="text-xs font-medium text-destructive">{nameError}</p>}
        </div>}
        {creating && <div className="space-y-1.5">
          <span className="block text-sm font-medium">{t("admin.access.roles.kind")}</span>
          <SelectMenu ariaLabel={t("admin.access.roles.kind")} value={kind} onChange={(value) => setKind(value as RoleKind)} options={KINDS.map((k) => ({ value: k, label: t(`admin.access.kind.${k}`) }))} className="w-48" />
        </div>}
      </div>}

      <RightsPicker key={kind} kind={kind} catalogue={catalogue} chosen={chosen} held={held} readOnly={readOnly}
        onChange={setChosen} />

      {!creating && <Holders holders={holders} counts={holding} error={holdersError} onRetry={onRetryHolders} />}

      {!readOnly && <div className="sticky -bottom-4 z-10 -mx-4 bg-background px-4 py-3 md:hidden">{saveButton("w-full")}</div>}

      <ConfirmDialog open={deleting} tone="danger" busy={deleteBusy} busyLabel={t("busy.deleting")} error={deleteError}
        title={t("admin.access.roles.deleteTitle", { name: base.name })}
        description={!taken ? t("admin.access.roles.deleteBody") : holderNames ? t("admin.access.roles.deleteHeld", { names: holderNames }) : t("admin.access.roles.deleteHeldElsewhere", holding)}
        disabled={taken} confirmLabel={t("admin.access.roles.delete")}
        onCancel={() => { if (!deleteBusy) setDeleting(false) }} onConfirm={() => void remove()} />
    </div>
  )
}

// The address is empty for who neither gives roles nor reads personal data.
const holderName = (holder: Grant) => holder.SubjectName || holder.SubjectEmail || holder.SubjectID.slice(0, 8)

function Holders({ holders, counts, error, onRetry }: { holders: Grant[] | null; counts: { people: number; groups: number }; error: unknown; onRetry: () => void }) {
  // Who may see roles but not the grants keeps the counts; a list that waits for a second factor says so.
  const t = useT()
  const refused = error as { status?: number; code?: number } | null
  const hidden = refused?.status === 403 && refused.code !== SECOND_FACTOR_NEEDED
  const state = error && !holders ? "error" : !holders ? "loading" : holders.length === 0 ? "empty" : null
  return (
    <section aria-labelledby="role-holders" className="space-y-3">
      <h2 id="role-holders" className="text-base font-semibold text-foreground">{t("admin.access.roles.holders")}
        <span className="font-normal text-muted-foreground"> · {t("admin.access.roles.counts", counts)}</span></h2>
      {!hidden && <TableWrap label={t("admin.access.roles.holders")} rows={3}>
        <table aria-labelledby="role-holders" className="ib-table ib-table--cards">
          <thead><tr><Th>{t("admin.access.roles.holder")}</Th><Th>{t("admin.access.roles.holderType")}</Th><Th>{t("admin.access.grants.until")}</Th></tr></thead>
          {state ? <TableState colSpan={3} kind={state} message={t(state === "error" ? "admin.access.grants.loadError" : counts.people + counts.groups > 0 ? "admin.access.roles.heldElsewhere" : "admin.access.roles.noHolders")} error={error} onRetry={onRetry} /> : (
            <tbody>{holders!.map((holder) => (
              <tr key={holder.ID}>
                <td className="ib-table__primary">
                  <Link href={holder.SubjectType === "group" ? `/access/groups/detail?id=${encodeURIComponent(holder.SubjectID)}` : `/users/detail?id=${encodeURIComponent(holder.SubjectID)}`}
                    className="ib-table__name block py-1 hover:underline">{holderName(holder)}</Link>
                </td>
                <td className="ib-table__dim" data-label={t("admin.access.roles.holderType")}>{t(`admin.access.subject.${holder.SubjectType}`)}</td>
                <td className="ib-table__dim" data-label={t("admin.access.grants.until")}>{holder.ExpiresAt ? <time dateTime={holder.ExpiresAt}>{formatListDateTime(holder.ExpiresAt)}</time> : t("admin.access.grants.noEnd")}</td>
              </tr>
            ))}</tbody>
          )}
        </table>
      </TableWrap>}
    </section>
  )
}
