"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { Users, X } from "lucide-react"
import {
  changeModuleRole, ERR_NO_ACCOUNT, giveModuleAccess, listGroupOptions, listModuleGrants, MODULE_ROLES, OWNER_ROLE,
  setModuleAuthor, takeModuleAccess, type GroupOption, type ModuleGrant, type ModuleRole,
} from "@/api/exercises/grants"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import type { PersonPick } from "@/api/people"
import { PersonField } from "@/components/people/PersonField"
import { LoadError } from "@/components/ui/load-error"
import { Segmented } from "@/components/ui/segmented"
import { SelectMenu } from "@ui/controls/select-menu"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { toastApiError } from "@/components/ui/toastApiError"
import { useT } from "@/i18n/useT"
import { exerciseErrorCode, exerciseErrorMessage } from "@/lib/exerciseErrors"
import { getLocale } from "@/lib/language"
import { useRole } from "@/lib/useRole"

/** A row keeps its key while the server gives its grant another id (another role is another grant). */
type Row = ModuleGrant & { key: string }

const isRole = (role: string): role is ModuleRole => (MODULE_ROLES as readonly string[]).includes(role)

/** Module roles the dialog does not give: they are only named, and can be taken back. */
const OTHER_ROLES: Record<string, string> = { catalog_author: "exercises.grants.level.catalog_author", module_export: "exercises.grants.level.module_export" }

/**
 * Who may use a catalog module. The author gives, changes and takes back access and can hand the module over; a
 * person who may only see the list reads it, and names an author when the module has none.
 */
export function ModuleAccessDialog({ moduleId, onClose, onAuthorChanged, onHandedOver }: {
  moduleId: string
  onClose: () => void
  /** The module was handed over: what the page allows has changed. */
  onAuthorChanged: () => void
  /** The author gave the module away: the dialog is closed, they may have no right to it any more. */
  onHandedOver: () => void
}) {
  const t = useT()
  const { me } = useRole()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null)
  const [removing, setRemoving] = useState<Row | null>(null)
  const [removeBusy, setRemoveBusy] = useState(false)
  const [removeError, setRemoveError] = useState("")
  const [handing, setHanding] = useState(false)
  // Role changes and removals go one after another, so each one uses the id the previous one left.
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const ids = useRef(new Map<string, string>())

  const load = useCallback(() => listModuleGrants(moduleId).then((grants) => {
    setFailed(null)
    ids.current = new Map(grants.map((grant) => [grant.ID, grant.ID]))
    setRows(grants.map((grant) => ({ ...grant, key: grant.ID })))
  }), [moduleId])

  const read = useCallback(() => {
    load().catch((cause) => setFailed({ cause }))
  }, [load])
  useEffect(read, [read])

  const owner = rows?.find((row) => row.Role === OWNER_ROLE)
  const isAuthor = Boolean(me && rows?.some((row) => row.Role === OWNER_ROLE && row.SubjectID === me.ID))

  const reload = () => load().catch(toastApiError)

  function changeRole(row: Row, role: ModuleRole) {
    setRows((list) => list?.map((item) => item.key === row.key ? { ...item, Role: role } : item) ?? null)
    queue.current = queue.current.then(async () => {
      try {
        ids.current.set(row.key, await changeModuleRole(moduleId, ids.current.get(row.key) ?? row.ID, role))
      } catch (error) {
        toastApiError(error)
        await reload()
      }
    })
  }

  async function remove() {
    if (!removing) return
    setRemoveBusy(true)
    setRemoveError("")
    const done = queue.current.then(() => takeModuleAccess(moduleId, ids.current.get(removing.key) ?? removing.ID))
    queue.current = done.catch(() => undefined)
    try {
      await done
      setRows((list) => list?.filter((item) => item.key !== removing.key) ?? null)
      setRemoving(null)
    } catch (error) {
      setRemoveError(exerciseErrorMessage(error))
    } finally {
      setRemoveBusy(false)
    }
  }

  const name = (row: Row) => row.SubjectName || row.SubjectEmail || t("exercises.grants.noName")

  return <>
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-w-xl" aria-describedby={undefined}>
        <DialogHeader className="flex-row items-center justify-between gap-3 space-y-0">
          <DialogTitle>{t("exercises.grants.title")}</DialogTitle>
          <DialogClose asChild>
            <Button type="button" variant="ghost" size="icon" className="-my-2 shrink-0" aria-label={t("exercises.grants.close")}><X aria-hidden="true" className="h-4 w-4" /></Button>
          </DialogClose>
        </DialogHeader>

        {rows === null
          ? failed
            ? <LoadError message={t("exercises.grants.loadError")} error={failed.cause} className="h-60 min-h-0" onRetry={read} />
            : <LoadingArea compact className="h-60" label={t("admin.loading")} />
          : <>
            {isAuthor && <AddForm moduleId={moduleId} onAdded={reload} />}
            {!owner && <AuthorForm moduleId={moduleId} label={t("exercises.grants.nameAuthor")} onDone={() => { void reload(); onAuthorChanged() }} />}
            <ul className="divide-y divide-border border-t border-border">
              {rows.map((row) => {
                const group = row.SubjectType === "group"
                const sub = [row.SubjectName ? row.SubjectEmail : "", row.ExpiresAt ? t("exercises.grants.till", { date: new Date(row.ExpiresAt).toLocaleDateString(getLocale()) }) : ""].filter(Boolean).join(" · ")
                return <li key={row.key} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">{group && <Users aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}<span className="truncate">{name(row)}</span></p>
                    {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
                  </div>
                  {row.Role === OWNER_ROLE
                    ? <>
                      <span className="text-sm text-muted-foreground">{t("exercises.grants.author")}</span>
                      {isAuthor && <Button type="button" variant="outline" onClick={() => setHanding(true)}>{t("exercises.grants.handOver")}</Button>}
                    </>
                    : <>
                      {isAuthor && isRole(row.Role)
                        ? <SelectMenu ariaLabel={t("exercises.grants.roleOf", { name: name(row) })} value={row.Role} className="w-44" options={roleOptions(t)}
                          onChange={(value) => { if (value !== row.Role) changeRole(row, value as ModuleRole) }} />
                        : <span className="text-sm text-muted-foreground">{t(isRole(row.Role) ? `exercises.grants.level.${row.Role}` : OTHER_ROLES[row.Role] ?? "exercises.grants.level.other")}</span>}
                      {isAuthor && <HoverTooltip text={t("exercises.grants.remove")}><Button type="button" variant="ghost" size="icon" aria-label={t("exercises.grants.removeOf", { name: name(row) })} onClick={() => { setRemoveError(""); setRemoving(row) }}>
                        <X aria-hidden="true" className="h-4 w-4" />
                      </Button></HoverTooltip>}
                    </>}
                </li>
              })}
            </ul>
          </>}
      </DialogContent>
    </Dialog>
    <ConfirmDialog open={removing !== null} tone="danger" busy={removeBusy} busyLabel={t("exercises.grants.removing")} error={removeError}
      title={t("exercises.grants.removeTitle")} confirmLabel={t("exercises.grants.remove")}
      description={removing && <>{name(removing)}. {removing.AttachedEvents > 0 && t("exercises.grants.stays", { count: removing.AttachedEvents })}</>}
      onCancel={() => setRemoving(null)} onConfirm={() => void remove()} />
    {handing && <Dialog open onOpenChange={(open) => { if (!open) setHanding(false) }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("exercises.grants.handOverTitle")}</DialogTitle>
          <DialogDescription>{t("exercises.grants.handOverDescription")}</DialogDescription>
        </DialogHeader>
        <AuthorForm moduleId={moduleId} label={t("exercises.grants.handOver")} onCancel={() => setHanding(false)}
          onDone={(email) => {
            // The former author may no longer read the list, so it is not read again.
            toast.success(t("exercises.grants.handedOver", { email }))
            onClose()
            onHandedOver()
          }} />
      </DialogContent>
    </Dialog>}
  </>
}

const roleOptions = (t: ReturnType<typeof useT>) => MODULE_ROLES.map((value) => ({ value, label: t(`exercises.grants.level.${value}`), description: t(`exercises.grants.roleHelp.${value}`) }))

/** The field for a person with its own error: somebody who cannot be added is said here. */
function usePerson() {
  const t = useT()
  const [person, setPerson] = useState<{ pick: PersonPick; name: string } | null>(null)
  const [error, setError] = useState("")
  // Another key is an empty field.
  const [round, setRound] = useState(0)
  const errorId = useId()
  const fieldId = useId()
  return {
    person,
    reset: () => { setPerson(null); setError(""); setRound((n) => n + 1) },
    /** True when the failure belongs to the field. */
    take: (cause: unknown) => {
      if (exerciseErrorCode(cause) !== ERR_NO_ACCOUNT) return false
      setError(t("exercises.grants.noAccount"))
      return true
    },
    input: (label: string, disabled: boolean) => <PersonField key={round} id={fieldId} disabled={disabled} aria-label={label}
      aria-invalid={Boolean(error) || undefined} aria-describedby={error ? errorId : undefined} onChange={(pick, name) => { setPerson(pick && { pick, name }); setError("") }} />,
    message: error && <p id={errorId} role="alert" className="text-xs text-destructive">{error}</p>,
  }
}

function AddForm({ moduleId, onAdded }: { moduleId: string; onAdded: () => Promise<unknown> }) {
  const t = useT()
  const [groups, setGroups] = useState<GroupOption[] | null>(null)
  const [kind, setKind] = useState<"user" | "group">("user")
  const [group, setGroup] = useState("")
  const [role, setRole] = useState<ModuleRole>("module_uses")
  const [until, setUntil] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const field = usePerson()
  const who = kind === "user" ? field.person !== null : group !== ""

  // Only somebody who may see the groups is offered a group.
  useEffect(() => {
    let active = true
    listGroupOptions().then((list) => { if (active) setGroups(list) }).catch(() => undefined)
    return () => { active = false }
  }, [])

  async function add(event: React.FormEvent) {
    event.preventDefault()
    if (!who || busy) return
    setBusy(true)
    setError("")
    try {
      const grant = { Role: role, ExpiresAt: until ? new Date(until).toISOString() : null }
      const pick = field.person?.pick
      await giveModuleAccess(moduleId, kind === "group" || !pick ? { SubjectType: "group", SubjectID: group, ...grant }
        : "UserID" in pick ? { SubjectType: "user", SubjectID: pick.UserID, ...grant } : { SubjectType: "user", Email: pick.Email, ...grant })
      field.reset()
      setGroup("")
      setUntil("")
      toast.success(t("exercises.grants.added"))
      await onAdded()
    } catch (cause) {
      if (!field.take(cause)) setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return <form method="post" onSubmit={(event) => void add(event)} className="grid gap-2">
    {Boolean(groups?.length) && <Segmented ariaLabel={t("exercises.grants.kind")} className="justify-self-start" value={kind} onChange={(value) => { setKind(value as "user" | "group"); setError("") }}
      options={[{ value: "user", label: t("exercises.grants.person") }, { value: "group", label: t("exercises.grants.group") }]} />}
    {kind === "user"
      ? <>{field.input(t("exercises.grants.email"), busy)}{field.message}</>
      : <SelectMenu ariaLabel={t("exercises.grants.group")} value={group} onChange={setGroup} disabled={busy} className="w-full" placeholder={t("exercises.grants.pickGroup")}
        options={(groups ?? []).map(({ ID, Name }) => ({ value: ID, label: Name }))} />}
    <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
      <SelectMenu ariaLabel={t("exercises.grants.roleLabel")} value={role} onChange={(value) => setRole(value as ModuleRole)} disabled={busy} className="w-full" options={roleOptions(t)} />
      <DateTimePicker value={until} onChange={(value) => { setUntil(value); setError("") }} disabled={busy} allowClear aria-label={t("exercises.grants.until")} placeholder={t("exercises.grants.noEnd")} />
      <Button type="submit" disabled={!who} busy={busy} busyLabel={t("exercises.grants.adding")}>{t("exercises.grants.add")}</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </form>
}

/** Names the author by address: the hand-over of the author, or the author of a module left without one. */
function AuthorForm({ moduleId, label, onDone, onCancel }: { moduleId: string; label: string; onDone: (email: string) => void; onCancel?: () => void }) {
  const t = useT()
  const field = usePerson()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!field.person || busy) return
    setBusy(true)
    setError("")
    try {
      await setModuleAuthor(moduleId, field.person.pick)
      onDone(field.person.name)
    } catch (cause) {
      if (!field.take(cause)) setError(exerciseErrorMessage(cause))
      setBusy(false)
    }
  }

  const send = <Button type="submit" disabled={!field.person} busy={busy} busyLabel={t("exercises.grants.saving")}>{label}</Button>
  const failure = error && <p role="alert" className="text-sm text-destructive">{error}</p>
  // In its own dialog the buttons sit in the footer; above the list the button stands beside the field.
  if (onCancel) return <form method="post" onSubmit={(event) => void submit(event)} className="grid gap-3">
    <div className="grid gap-1">{field.input(t("exercises.grants.email"), busy)}{field.message}</div>
    {failure}
    <DialogFooter>
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t("admin.exPage.dialog.cancel")}</Button>
      {send}
    </DialogFooter>
  </form>

  return <form method="post" onSubmit={(event) => void submit(event)} className="grid gap-2">
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1 basis-56">{field.input(t("exercises.grants.email"), busy)}</div>
      {send}
    </div>
    {field.message}
    {failure}
  </form>
}
