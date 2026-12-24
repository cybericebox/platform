"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { apiDelete, apiGet, apiPost, apiPut } from "@/api/client"
import type { CursorPage } from "@/api/pagination"
import type { EventManager } from "@/api/events/catalog"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadingArea } from "@/components/ui/spinner"
import { LoadError } from "@/components/ui/load-error"
import { toast } from "@/components/ui/toast"
import { Card, CardContent } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FieldHelp } from "@/components/ui/field-help"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { Input } from "@/components/ui/input"
import { SelectMenu } from "@/components/ui/select-menu"
import { useAccess, useAssignableRoles } from "@/lib/access"
import { useRole } from "@/lib/useRole"
import { eventRoleLabel, hasPlatformEventRead, roleLabel } from "@/lib/roles"
import { errorOr } from "@/i18n/apiError"

type UserSummary = { ID: string; FirstName: string; LastName: string; Email: string; Role?: string }
type InviteResult = { Email: string; Error?: string }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const managerRoles = [1, 2].map((code) => ({ value: String(code), label: eventRoleLabel(code) }))
// Platform administrators already read every event, so only the write role is offered to them.
const writeRoles = managerRoles.filter((option) => option.value === "1")
// A redundant viewer row keeps its shown value, but only the write role can be picked.
const redundantRoles = managerRoles.map((option) => option.value === "2" ? { ...option, disabled: true } : option)

function nameOf(user: UserSummary | undefined, fallback: string): string {
  if (!user) return fallback
  return `${user.FirstName ?? ""} ${user.LastName ?? ""}`.trim() || user.Email || fallback
}

export function EventManagersCard({ eventID, managers, editable, onChanged, onRemoved }: {
  eventID: string
  managers: EventManager[]
  editable: boolean
  onChanged: (manager: EventManager) => void
  onRemoved?: (userID: string) => void
}) {
  const t = useT()
  const { can } = useRole()
  const assignablePlatformRoles = useAssignableRoles()
  // By the new access model nobody is refused as a viewer for reading every event already: rights do not overlap badly.
  const byAccess = useAccess().status === "ready"
  const readsAll = (role: string | undefined) => !byAccess && hasPlatformEventRead(role)
  const [users, setUsers] = useState<Record<string, UserSummary>>({})
  const [adding, setAdding] = useState(false)
  const [search, setSearch] = useState("")
  const [matches, setMatches] = useState<UserSummary[]>([])
  const [searching, setSearching] = useState(false)
  const [searchedQuery, setSearchedQuery] = useState("")
  const [foundExact, setFoundExact] = useState(false)
  const [selected, setSelected] = useState<UserSummary | null>(null)
  const [newRole, setNewRole] = useState("1")
  const [platformRole, setPlatformRole] = useState("user")
  const [busyID, setBusyID] = useState("")
  // Inline role changes: shown at once (optimistic), saved one after another, never disabling any control.
  const [pendingRoles, setPendingRoles] = useState<Record<string, number>>({})
  const wantedRoles = useRef<Record<string, number>>({})
  const roleQueue = useRef<Promise<void>>(Promise.resolve())
  const [removing, setRemoving] = useState<EventManager | null>(null)
  const [removeError, setRemoveError] = useState("")
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [searchKey, setSearchKey] = useState(0)

  useEffect(() => {
    let active = true
    Promise.allSettled(managers.map((manager) => apiGet<UserSummary>(`/api/users/${encodeURIComponent(manager.UserID)}`)))
      .then((results) => {
        if (!active) return
        setUsers((previous) => {
          const next = { ...previous }
          results.forEach((result) => { if (result.status === "fulfilled") next[result.value.ID] = result.value })
          return next
        })
      })
    return () => { active = false }
  }, [managers])

  useEffect(() => {
    if (!adding || !search.trim()) return
    let active = true
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ search: search.trim(), pageSize: "10" })
      setSearching(true)
      setError(null)
      apiGet<CursorPage<UserSummary>>(`/api/users?${query}`)
        .then((page) => { if (active) { setMatches((page.Items ?? []).filter((user) => !managers.some((manager) => manager.UserID === user.ID))); setFoundExact((page.Items ?? []).some((user) => user.Email.toLowerCase() === search.trim().toLowerCase())); setSearchedQuery(search.trim()) } })
        .catch((cause) => { if (active) setError({ cause }) })
        .finally(() => { if (active) setSearching(false) })
    }, 250)
    return () => { active = false; window.clearTimeout(timer) }
  }, [adding, managers, search, searchKey])

  async function save(userID: string, role: number) {
    setBusyID(userID)
    setError(null)
    try {
      const result = await apiPut<EventManager>(`/api/events/${encodeURIComponent(eventID)}/managers/${encodeURIComponent(userID)}`, { Role: role })
      onChanged(result)
      toast.success(t("admin.events.manager.saved"))
      if (selected?.ID === userID) {
        setUsers((previous) => ({ ...previous, [selected.ID]: selected }))
        setSelected(null)
        setSearch("")
        setMatches([])
        setAdding(false)
      }
    } catch (err) {
      toast.error(errorOr(err, t("admin.events.manager.saveError")))
    } finally {
      setBusyID("")
    }
  }

  function clearPendingRole(userID: string) {
    delete wantedRoles.current[userID]
    setPendingRoles((previous) => { const next = { ...previous }; delete next[userID]; return next })
  }

  function changeRole(userID: string, role: number) {
    wantedRoles.current[userID] = role
    setPendingRoles((previous) => ({ ...previous, [userID]: role }))
    roleQueue.current = roleQueue.current.then(async () => {
      const wanted = wantedRoles.current[userID]
      if (wanted === undefined) return
      try {
        const result = await apiPut<EventManager>(`/api/events/${encodeURIComponent(eventID)}/managers/${encodeURIComponent(userID)}`, { Role: wanted })
        // Keep the shown choice while a newer change is waiting; otherwise the server answer takes over.
        if (wantedRoles.current[userID] === wanted) clearPendingRole(userID)
        onChanged(result)
        toast.success(t("admin.events.manager.saved"))
      } catch (err) {
        if (wantedRoles.current[userID] === wanted) clearPendingRole(userID)
        toast.error(errorOr(err, t("admin.events.manager.saveError")))
      }
    })
  }

  const inviteEmail = search.trim().toLowerCase()
  const canInvite = editable && can("users.invite") && EMAIL_RE.test(inviteEmail) && searchedQuery.toLowerCase() === inviteEmail && !searching && !selected && !foundExact

  // The picked user, or the account about to be invited, already reads every event.
  const newIsAdmin = selected ? readsAll(selected.Role) : canInvite && readsAll(platformRole)
  const grantRoles = newIsAdmin ? writeRoles : managerRoles

  // One fixed-size results block: crest while searching, matches, or the empty state before the invite form.
  const showResults = !selected && (searching || matches.length > 0 || canInvite)

  async function inviteAndAdd() {
    if (!canInvite || !assignablePlatformRoles.includes(platformRole)) return
    setBusyID("invite")
    setError(null)
    let invited = false
    try {
      const results = await apiPost<InviteResult[]>("/api/users/invite", { Emails: [inviteEmail], Role: platformRole })
      if (!results?.[0] || results[0].Error) throw new Error(results?.[0]?.Error ?? "invite_failed")
      invited = true
      const page = await apiGet<CursorPage<UserSummary>>(`/api/users?${new URLSearchParams({ search: inviteEmail, pageSize: "10" })}`)
      const user = (page.Items ?? []).find((item) => item.Email.toLowerCase() === inviteEmail)
      if (!user) throw new Error("invited_user_not_found")
      const manager = await apiPut<EventManager>(`/api/events/${encodeURIComponent(eventID)}/managers/${encodeURIComponent(user.ID)}`, { Role: newIsAdmin ? 1 : Number(newRole) })
      setUsers((previous) => ({ ...previous, [user.ID]: user }))
      onChanged(manager)
      toast.success(t("admin.events.manager.invited"))
      setSearch("")
      setSearchedQuery("")
      setMatches([])
      setAdding(false)
    } catch (cause) {
      toast.error(invited ? t("admin.events.manager.invitedNotAssigned") : errorOr(cause, t("admin.events.manager.inviteError")))
    } finally {
      setBusyID("")
    }
  }

  async function remove() {
    if (!removing) return
    setBusyID(removing.UserID)
    setError(null)
    try {
      await apiDelete(`/api/events/${encodeURIComponent(eventID)}/managers/${encodeURIComponent(removing.UserID)}`)
      onRemoved?.(removing.UserID)
      toast.success(t("admin.events.manager.removed"))
      setRemoving(null)
    } catch (err) {
      setRemoveError(errorOr(err, t("admin.events.manager.removeError")))
    } finally {
      setBusyID("")
    }
  }

  return <Card><CardContent className="pt-5">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-base font-semibold text-foreground">{t("admin.events.manager.title")}</h3><p className="mt-1 text-sm text-muted-foreground">{t("admin.events.manager.description")}</p></div>
      {editable && <Button type="button" variant="outline" size="sm" onClick={() => { setAdding((value) => !value); setError(null) }}>{adding ? t("admin.events.dialog.cancel") : t("admin.events.manager.add")}</Button>}
    </div>

    {error && <LoadError message={t("admin.events.manager.searchError")} error={error.cause} compact onRetry={() => setSearchKey((key) => key + 1)} />}
    <ul className="divide-y divide-border">
      {managers.map((manager) => {
        const user = users[manager.UserID]
        const displayName = nameOf(user, manager.UserID)
        // A viewer row of platform staff adds nothing: they read every event anyway.
        const redundant = manager.Role === 2 && readsAll(user?.Role)
        return <li key={manager.UserID} className="flex flex-wrap items-center gap-3 py-3">
          <div className="min-w-0 flex-1">
            <Link className="break-words text-sm font-medium text-primary hover:underline" href={`/users/detail?id=${encodeURIComponent(manager.UserID)}`}>{displayName}</Link>
            {user?.Email && user.Email !== displayName && <p className="break-all text-xs text-muted-foreground">{user.Email}</p>}
            {redundant && <HoverTooltip text={t("admin.events.manager.redundantHint")}><span className="mt-1 inline-flex rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">{t("admin.events.manager.redundant")}</span></HoverTooltip>}
          </div>
          {manager.Role === 0 ? <span className="text-sm text-muted-foreground">{eventRoleLabel(0)}</span> : editable ? <>
            <SelectMenu value={String(pendingRoles[manager.UserID] ?? manager.Role)} onChange={(value) => changeRole(manager.UserID, Number(value))} options={redundant ? redundantRoles : managerRoles} ariaLabel={t("admin.events.manager.changeRole", { name: displayName })} className="w-36" />
            <Button type="button" variant="outline" size="sm" onClick={() => { setRemoveError(""); setRemoving(manager) }} aria-label={t("admin.events.manager.removeName", { name: displayName })}>{t("admin.events.manager.remove")}</Button>
          </> : <span className="text-sm text-muted-foreground">{eventRoleLabel(manager.Role)}</span>}
        </li>
      })}
    </ul>
    <p className="mt-3 text-xs text-muted-foreground">{t("admin.events.manager.implicitViewerNote")}</p>

    {adding && editable && <div className="mt-4 space-y-3 rounded-md border border-border p-3">
      <div className="flex items-center gap-1.5"><label className="text-sm font-medium" htmlFor="event-manager-search">{t("admin.events.manager.user")}</label><FieldHelp text={t("admin.events.manager.userHelp")} /></div>
      <Input id="event-manager-search" value={search} onChange={(event) => { setSearch(event.target.value); setSelected(null); setMatches([]); setSearchedQuery(""); setFoundExact(false) }} placeholder={t("admin.events.manager.searchPlaceholder")} autoComplete="off" />
      {showResults && <div className="flex h-48 flex-col overflow-y-auto rounded-md border border-border">
        {searching ? <LoadingArea compact className="flex-1" label={t("admin.events.manager.searching")} /> : matches.length > 0 ? <ul>{matches.map((user) => <li key={user.ID}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => { setSelected(user); setSearch(`${nameOf(user, user.ID)} — ${user.Email}`); setMatches([]) }}>{nameOf(user, user.ID)} <span className="text-muted-foreground">{user.Email}</span></button></li>)}</ul> : <EmptyState message={t("admin.events.manager.notFoundInvite")} compact className="flex-1" />}
      </div>}
      <div className="flex flex-wrap items-end gap-2"><div className="space-y-1.5"><div className="flex items-center gap-1.5"><span className="text-sm font-medium">{t("admin.events.manager.eventRole")}</span><FieldHelp text={t("admin.events.manager.eventRoleHelp")} /></div><SelectMenu value={newIsAdmin ? "1" : newRole} onChange={setNewRole} options={grantRoles} ariaLabel={t("admin.events.manager.newRole")} className="w-40" />{newIsAdmin && <p className="max-w-xs text-xs text-muted-foreground">{t("admin.events.manager.platformReadNote")}</p>}</div><Button type="button" busy={!!selected && busyID === selected.ID} busyLabel={t("busy.adding")} disabled={!selected || !!busyID} onClick={() => { if (selected) void save(selected.ID, newIsAdmin ? 1 : Number(newRole)) }}>{t("admin.events.manager.grant")}</Button></div>
      {canInvite && <div className="space-y-2 border-t border-border pt-3">{matches.length > 0 && <p className="text-sm text-muted-foreground">{t("admin.events.manager.notFoundInvite")}</p>}<div className="flex flex-wrap items-end gap-2"><div className="space-y-1.5"><div className="flex items-center gap-1.5"><span className="text-sm font-medium">{t("admin.events.manager.platformRole")}</span><FieldHelp text={t("admin.events.manager.platformRoleHelp")} /></div><SelectMenu value={platformRole} onChange={setPlatformRole} options={assignablePlatformRoles.map((role) => ({ value: role, label: roleLabel(role) }))} ariaLabel={t("admin.events.manager.platformRole")} disabled={!!busyID} className="w-44" /></div><Button type="button" variant="outline" busy={busyID === "invite"} busyLabel={t("busy.inviting")} disabled={!!busyID} onClick={() => void inviteAndAdd()}>{t("admin.events.manager.inviteAndAdd")}</Button></div></div>}
    </div>}

    <ConfirmDialog open={!!removing} onCancel={() => { if (!busyID) setRemoving(null) }} tone="danger"
      busy={!!removing && busyID === removing.UserID} busyLabel={t("busy.removing")} disabled={!!busyID} error={removeError}
      title={t("admin.events.manager.removeTitle")}
      description={removing ? t("admin.events.manager.removeBody", { name: nameOf(users[removing.UserID], removing.UserID) }) : ""}
      cancelLabel={t("admin.events.dialog.cancel")} confirmLabel={t("admin.events.manager.removeConfirm")}
      onConfirm={() => void remove()} />
  </CardContent></Card>
}
