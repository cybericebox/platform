"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { Users, X } from "lucide-react"
import {
  changeModuleRole, changeModuleShare, ERR_NO_ACCOUNT, giveModuleAccess, listGroupOptions, listModuleGrants, MODULE_ROLES, OWNER_ROLE,
  setModuleAuthor, takeModuleAccess, type GroupOption, type ModuleGrant, type ModuleRole,
} from "@/api/exercises/grants"
import { Button } from "@/components/ui/button"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { FieldHelp } from "@/components/ui/field-help"
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import type { PersonPick } from "@/api/people"
import { PersonField } from "@/components/people/PersonField"
import { LoadError } from "@/components/ui/load-error"
import { Segmented } from "@/components/ui/segmented"
import { SelectMenu } from "@ui/controls/select-menu"
import { Switch } from "@/components/ui/switch"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { toastApiError } from "@/components/ui/toastApiError"
import { useT } from "@/i18n/useT"
import { exerciseErrorCode, exerciseErrorMessage } from "@/lib/exerciseErrors"
import { getLocale } from "@/lib/language"
import { savedToast } from "@ui/feedback/saved"

/** A row keeps its key while the server gives its grant another id (another role is another grant). */
type Row = ModuleGrant & { key: string }

const isRole = (role: string): role is ModuleRole => (MODULE_ROLES as readonly string[]).includes(role)

/** Module roles the dialog does not give: they are only named, and can be taken back. */
const OTHER_ROLES: Record<string, string> = { catalog_author: "exercises.grants.level.catalog_author", module_export: "exercises.grants.level.module_export" }

/** What the server lets the caller do with the access of this module; the dialog works out nothing itself. */
export type AccessAbilities = {
  add: boolean
  /** Switch «May give access». */
  share: boolean
  handOver: boolean
  nameAuthor: boolean
  /** The latest end the caller may give; null: no limit. */
  until: string | null
}

/**
 * Who may use a catalog module, as in a shared document: the author, the people and groups with their level, and who
 * of the editors may give access too. What can be changed comes with each row.
 */
export function ModuleAccessDialog({ moduleId, abilities, onClose, onAuthorChanged, onHandedOver }: {
  moduleId: string
  abilities: AccessAbilities
  onClose: () => void
  /** The module was handed over: what the page allows has changed. */
  onAuthorChanged: () => void
  /** The author gave the module away: the dialog is closed, they may have no right to it any more. */
  onHandedOver: () => void
}) {
  const t = useT()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null)
  const [removing, setRemoving] = useState<Row | null>(null)
  const [removeBusy, setRemoveBusy] = useState(false)
  const [removeError, setRemoveError] = useState("")
  // Removing is a step of this dialog too: the focus starts on «Скасувати» and goes back to the cross it came from.
  const cancelRemove = useRef<HTMLButtonElement>(null)
  const removeFrom = useRef<HTMLElement | null>(null)
  const removingNow = removing !== null
  useEffect(() => {
    if (removingNow) cancelRemove.current?.focus()
    else if (removeFrom.current?.isConnected) removeFrom.current.focus()
  }, [removingNow])
  const stay = () => { if (!removeBusy) setRemoving(null) }
  // Handing the module over is a step of this dialog, not a dialog over it.
  const [handing, setHanding] = useState(false)
  const handButton = useRef<HTMLButtonElement>(null)
  const handedBack = useRef(false)
  const back = () => { handedBack.current = true; setHanding(false) }
  useEffect(() => {
    if (handing || !handedBack.current) return
    handedBack.current = false
    handButton.current?.focus()
  }, [handing])
  // Roles picked and not saved yet, by row. Access is changed on «Зберегти» only.
  const [picked, setPicked] = useState<Record<string, ModuleRole>>({})
  const [saving, setSaving] = useState(false)
  // Saved roles and removals go one after another, so each one uses the id the previous one left.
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

  const reload = () => load().catch(toastApiError)

  const pick = (row: Row, role: ModuleRole) => setPicked((now) => {
    const next = { ...now }
    if (role === row.Role) delete next[row.key]
    else next[row.key] = role
    return next
  })
  const pending = (rows ?? []).filter((row) => picked[row.key] !== undefined)

  async function save() {
    setSaving(true)
    const done = queue.current.then(async () => {
      for (const row of pending) {
        const role = picked[row.key]!
        ids.current.set(row.key, await changeModuleRole(moduleId, ids.current.get(row.key) ?? row.ID, role))
        setRows((list) => list?.map((item) => item.key === row.key ? { ...item, Role: role } : item) ?? null)
        setPicked((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== row.key)))
      }
    })
    queue.current = done.catch(() => undefined)
    try {
      await done
      savedToast(t, t("exercises.answers.savedRole"))
    } catch (error) {
      toastApiError(error)
      setPicked({})
      await reload()
    } finally {
      setSaving(false)
    }
  }

  // One switch saves by itself: shown at once, sent in the same queue, put back if refused.
  function share(row: Row, on: boolean) {
    const show = (value: boolean) => setRows((list) => list?.map((item) => item.key === row.key ? { ...item, MayShare: value } : item) ?? null)
    show(on)
    const done = queue.current.then(async () => { ids.current.set(row.key, await changeModuleShare(moduleId, ids.current.get(row.key) ?? row.ID, on)) })
    queue.current = done.catch(() => undefined)
    done.then(() => savedToast(t, t("exercises.grants.share")), (error) => { show(!on); toastApiError(error) })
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
      toast.success(t("exercises.answers.accessTaken"))
    } catch (error) {
      setRemoveError(exerciseErrorMessage(error))
    } finally {
      setRemoveBusy(false)
    }
  }

  const name = (row: Row) => row.SubjectName || row.SubjectEmail || t("exercises.grants.noName")

  return <>
    <Dialog open onOpenChange={(open) => { if (!open && !removeBusy) onClose() }}>
      {/* no room kept for a scroll bar: it would make the right padding wider than the left */}
      <DialogContent className="max-w-xl ![scrollbar-gutter:auto]" aria-describedby={undefined}
        // Esc leaves the step first; a second one closes the dialog.
        onEscapeKeyDown={(event) => {
          if (handing) { event.preventDefault(); back() }
          else if (removing) { event.preventDefault(); stay() }
        }}>
        {removing && <>
          <DialogHeader>
            <DialogTitle>{t("exercises.grants.removeTitle")}</DialogTitle>
            <p className="text-sm text-muted-foreground">{name(removing)}. {removing.AttachedEvents > 0 && t("exercises.grants.stays", { count: removing.AttachedEvents })}</p>
          </DialogHeader>
          {removeError && <p role="alert" className="text-sm text-destructive">{removeError}</p>}
          <DialogFooter>
            <Button ref={cancelRemove} type="button" variant="outline" disabled={removeBusy} onClick={stay}>{t("exercises.grants.cancel")}</Button>
            <Button type="button" variant="destructive" busy={removeBusy} busyLabel={t("exercises.grants.removing")} onClick={() => void remove()}>{t("exercises.grants.remove")}</Button>
          </DialogFooter>
        </>}
        {handing && <>
          <DialogHeader>
            <DialogTitle>{t("exercises.grants.handOverTitle")}</DialogTitle>
            <p className="text-sm text-muted-foreground">{t("exercises.grants.handOverDescription")}</p>
          </DialogHeader>
          <AuthorForm moduleId={moduleId} label={t("exercises.grants.handOver")} onCancel={back}
            onDone={(email) => {
              // The former author may no longer read the list, so it is not read again.
              toast.success(t("exercises.grants.handedOver", { email }))
              onClose()
              onHandedOver()
            }} />
        </>}
        {/* kept while the step is shown, so what was typed and picked stays */}
        {/* the column may be narrower than its content asks, so both sides keep the dialog's padding on a phone */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4" hidden={handing || removingNow}>
        <DialogHeader className="flex-row items-center justify-between gap-3 space-y-0">
          {!handing && !removing && <DialogTitle>{t("exercises.grants.title")}</DialogTitle>}
          <DialogClose asChild>
            <Button type="button" variant="ghost" size="icon" className="-my-2 shrink-0" aria-label={t("exercises.grants.close")}><X aria-hidden="true" className="h-4 w-4" /></Button>
          </DialogClose>
        </DialogHeader>

        {rows === null
          ? failed
            ? <LoadError message={t("exercises.grants.loadError")} error={failed.cause} className="h-60 min-h-0" onRetry={read} />
            : <LoadingArea compact className="h-60" label={t("admin.loading")} />
          : <>
            {abilities.add && <AddForm moduleId={moduleId} canShare={abilities.share} until={abilities.until} onAdded={reload} />}
            {!owner && abilities.nameAuthor && <AuthorForm moduleId={moduleId} label={t("exercises.grants.nameAuthor")} onDone={() => { void reload(); onAuthorChanged() }} />}
            <ul className="divide-y divide-border border-t border-border">
              {rows.map((row) => {
                const group = row.SubjectType === "group"
                const sub = [row.SubjectName ? row.SubjectEmail : "", row.ExpiresAt ? t("exercises.grants.till", { date: new Date(row.ExpiresAt).toLocaleDateString(getLocale()) }) : "",
                  row.Role !== OWNER_ROLE && row.GrantedByName ? t("exercises.grants.by", { name: row.GrantedByName }) : ""].filter(Boolean).join(" · ")
                return <li key={row.key} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                  <div className={row.Role === OWNER_ROLE ? "min-w-0 flex-1 basis-40" : "min-w-0 flex-1 basis-40 max-sm:basis-full"}>
                    <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">{group && <Users aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}<span className="truncate">{name(row)}</span></p>
                    {sub && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{sub}</p>}
                  </div>
                  {row.Role === OWNER_ROLE
                    ? <div className="flex items-center gap-3">
                      <span className="text-sm text-muted-foreground">{t("exercises.grants.author")}</span>
                      {abilities.handOver && <Button ref={handButton} type="button" variant="outline" onClick={() => setHanding(true)}>{t("exercises.grants.handOver")}</Button>}
                    </div>
                    // the level and the cross stay together, on a phone on their own line under the name
                    : <div className="flex min-w-0 items-center gap-2 max-sm:basis-full">
                      {row.CanChange && isRole(row.Role)
                        ? <SelectMenu ariaLabel={t("exercises.grants.roleOf", { name: name(row) })} value={picked[row.key] ?? row.Role} className="w-44 max-sm:w-auto max-sm:flex-1" options={roleOptions(t)} disabled={saving}
                          onChange={(value) => pick(row, value as ModuleRole)} />
                        : <span className="text-sm text-muted-foreground">{t(isRole(row.Role) ? `exercises.grants.level.${row.Role}` : OTHER_ROLES[row.Role] ?? "exercises.grants.level.other")}</span>}
                      {row.CanRemove && <HoverTooltip text={t("exercises.grants.remove")}><Button type="button" variant="ghost" size="icon" aria-label={t("exercises.grants.removeOf", { name: name(row) })} onClick={(event) => { removeFrom.current = event.currentTarget; setRemoveError(""); setRemoving(row) }}>
                        <X aria-hidden="true" className="h-4 w-4" />
                      </Button></HoverTooltip>}
                    </div>}
                  {row.Role === "catalog_editor" && (row.CanShare
                    ? <label className="flex basis-full items-center gap-2 text-xs text-muted-foreground">
                      <Switch checked={row.MayShare} onCheckedChange={(on) => share(row, on)} aria-label={t("exercises.grants.shareOf", { name: name(row) })} />{t("exercises.grants.share")}
                    </label>
                    : row.MayShare && <p className="basis-full text-xs text-muted-foreground">{t("exercises.grants.share")}</p>)}
                </li>
              })}
            </ul>
            {pending.length > 0 && <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button type="button" variant="outline" disabled={saving} onClick={() => setPicked({})}>{t("exercises.grants.cancel")}</Button>
              <Button type="button" busy={saving} busyLabel={t("exercises.grants.saving")} onClick={() => void save()}>{t("exercises.grants.save")}</Button>
            </div>}
          </>}
        </div>
      </DialogContent>
    </Dialog>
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
    input: (label: string, disabled: boolean, autoFocus = false) => <PersonField key={round} id={fieldId} autoFocus={autoFocus} disabled={disabled} aria-label={label}
      aria-invalid={Boolean(error) || undefined} aria-describedby={error ? errorId : undefined} onChange={(pick, name) => { setPerson(pick && { pick, name }); setError("") }} />,
    message: error && <p id={errorId} role="alert" className="text-xs text-destructive">{error}</p>,
  }
}

function AddForm({ moduleId, canShare, until: limit, onAdded }: { moduleId: string; canShare: boolean; until: string | null; onAdded: () => Promise<unknown> }) {
  const t = useT()
  const [groups, setGroups] = useState<GroupOption[] | null>(null)
  const [kind, setKind] = useState<"user" | "group">("user")
  const [group, setGroup] = useState("")
  // Another key is an empty group field.
  const [groupRound, setGroupRound] = useState(0)
  const groupId = useId()
  const [role, setRole] = useState<ModuleRole>("module_uses")
  const [until, setUntil] = useState("")
  const [mayShare, setMayShare] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const field = usePerson()
  // Somebody whose own access ends gives it with an end too.
  const who = (kind === "user" ? field.person !== null : group !== "") && (!limit || until !== "")
  const sharing = canShare && role === "catalog_editor"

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
      const grant = { Role: role, ExpiresAt: until ? new Date(until).toISOString() : null, ...(sharing && mayShare ? { MayShare: true } : {}) }
      const pick = field.person?.pick
      await giveModuleAccess(moduleId, kind === "group" || !pick ? { SubjectType: "group", SubjectID: group, ...grant }
        : "UserID" in pick ? { SubjectType: "user", SubjectID: pick.UserID, ...grant } : { SubjectType: "user", Email: pick.Email, ...grant })
      field.reset()
      setGroup("")
      setGroupRound((n) => n + 1)
      setUntil("")
      setMayShare(false)
      toast.success(t("exercises.grants.added"))
      await onAdded()
    } catch (cause) {
      if (!field.take(cause)) setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return <form method="post" onSubmit={(event) => void add(event)} className="grid gap-2">
    {Boolean(groups?.length) && <Segmented ariaLabel={t("exercises.grants.kind")} block value={kind} onChange={(value) => { setKind(value as "user" | "group"); setError("") }}
      options={[{ value: "user", label: t("exercises.grants.person") }, { value: "group", label: t("exercises.grants.group") }]} />}
    {kind === "user"
      ? <>{field.input(t("exercises.grants.email"), busy)}{field.message}</>
      : <PersonField key={groupRound} id={groupId} disabled={busy} aria-label={t("exercises.grants.group")} onChange={(pick) => setGroup(pick && "UserID" in pick ? pick.UserID : "")}
        source={{
          // The groups this person was already given to choose from; the search only narrows them.
          find: async (query) => (groups ?? []).filter(({ Name }) => Name.toLocaleLowerCase().includes(query.toLocaleLowerCase())),
          placeholder: t("exercises.grants.groupSearch"), found: t("exercises.grants.groupsFound"), nobody: t("exercises.grants.groupNone"),
          failed: t("exercises.grants.loadError"), other: t("exercises.grants.groupOther"),
        }} />}
    <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
      <SelectMenu ariaLabel={t("exercises.grants.roleLabel")} value={role} onChange={(value) => setRole(value as ModuleRole)} disabled={busy} className="w-full" options={roleOptions(t)} />
      <DateTimePicker value={until} onChange={(value) => { setUntil(value); setError("") }} disabled={busy} allowClear={!limit} max={limit ? new Date(limit) : undefined} aria-label={t("exercises.grants.until")} placeholder={t(limit ? "exercises.grants.until" : "exercises.grants.noEnd")} />
      <Button type="submit" disabled={!who} busy={busy} busyLabel={t("exercises.grants.adding")}>{t("exercises.grants.add")}</Button>
    </div>
    {limit && <p className="text-xs text-muted-foreground">{t("exercises.grants.notLonger", { date: new Date(limit).toLocaleDateString(getLocale()) })}</p>}
    {sharing && <label className="flex items-center gap-2 text-sm">
      <Switch checked={mayShare} onCheckedChange={setMayShare} disabled={busy} aria-label={t("exercises.grants.share")} />{t("exercises.grants.share")}
      <FieldHelp text={t("exercises.grants.shareHelp")} />
    </label>}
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
    <div className="grid gap-1">{field.input(t("exercises.grants.email"), busy, true)}{field.message}</div>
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
