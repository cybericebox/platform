"use client"

import { useT } from "@/i18n/useT"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { useEffect, useState } from "react"
import Link from "next/link"
import { apiGet, apiPost } from "@/api/client"
import type { CursorPage } from "@/api/pagination"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { SelectMenu } from "@/components/ui/select-menu"
import { LoadingArea } from "@/components/ui/spinner"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { toast } from "@/components/ui/toast"
import { t } from "@/i18n/t"
import { errorOr } from "@/i18n/apiError"

type Participant = { UserID: string; Status: number; CreatedAt: string; DecidedAt: string | null; Invited?: boolean; InvitedTeamName?: string | null }
type UserSummary = { ID: string; FirstName: string; LastName: string; Email: string }

const filters = [
  { value: "", labelKey: "admin.events.filterAll" },
  { value: "1", labelKey: "admin.events.participants.filter.pending" },
  { value: "2", labelKey: "admin.events.participants.filter.approved" },
  { value: "3", labelKey: "admin.events.participants.filter.rejected" },
]
const statusKey: Record<number, string> = { 1: "admin.events.participants.status.pending", 2: "admin.events.participants.status.approved", 3: "admin.events.participants.status.rejected" }

// Invitations are pending rows too, but only the invited person can accept them.
function isInvitation(item: Participant): boolean {
  return item.Invited === true && item.Status === 1
}

function statusOf(item: Participant): string {
  if (isInvitation(item)) return item.InvitedTeamName ? t("admin.events.participants.status.invitedTeam", { team: item.InvitedTeamName }) : t("admin.events.participants.status.invited")
  return t(statusKey[item.Status] ?? "admin.events.participants.status.unknown")
}

function nameOf(user: UserSummary | undefined, fallback: string): string {
  if (!user) return fallback
  return `${user.FirstName ?? ""} ${user.LastName ?? ""}`.trim() || user.Email || fallback
}

export function EventParticipantsCard({ eventID, editable }: { eventID: string; editable: boolean }) {
  const t = useT()
  const [filter, setFilter] = useState("")
  const [reloadKey, setReloadKey] = useState(0)
  const [items, setItems] = useCachedState<Participant[]>(`event:${eventID}:participants:${filter}`, [], true)
  const [users, setUsers] = useCachedState<Record<string, UserSummary>>(`event:${eventID}:participants:users`, {})
  const [cursor, setCursor] = useCachedState(`event:${eventID}:participants:${filter}:cursor`, "", true)
  const [loading, setLoading] = useState(() => !hasCached(`event:${eventID}:participants:`))
  const [loadingMore, setLoadingMore] = useState(false)
  const [busyIDs, setBusyIDs] = useState<string[]>([])
  const [rejecting, setRejecting] = useState<Participant | null>(null)
  const [rejectError, setRejectError] = useState("")
  const [error, setError] = useState<{ message: string; cause: unknown } | null>(null)

  useEffect(() => {
    let active = true
    const query = new URLSearchParams({ pageSize: "20" })
    if (filter) query.set("status", filter)
    apiGet<CursorPage<Participant>>(`/api/events/${encodeURIComponent(eventID)}/participants?${query}`)
      .then((page) => { if (active) { setItems(page.Items ?? []); setCursor(page.NextCursor ?? ""); setError(null) } })
      .catch((cause) => { if (active) setError({ message: "admin.events.participants.loadError", cause }) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [eventID, filter, reloadKey, setItems, setCursor])

  useEffect(() => {
    let active = true
    Promise.allSettled(items.map((item) => apiGet<UserSummary>(`/api/users/${encodeURIComponent(item.UserID)}`)))
      .then((results) => {
        if (!active) return
        setUsers((previous) => {
          const next = { ...previous }
          results.forEach((result) => { if (result.status === "fulfilled") next[result.value.ID] = result.value })
          return next
        })
      })
    return () => { active = false }
  }, [items, setUsers])

  async function loadMore() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    setError(null)
    const query = new URLSearchParams({ pageSize: "20", cursor })
    if (filter) query.set("status", filter)
    try {
      const page = await apiGet<CursorPage<Participant>>(`/api/events/${encodeURIComponent(eventID)}/participants?${query}`)
      setItems((current) => [...current, ...(page.Items ?? [])])
      setCursor(page.NextCursor ?? "")
    } catch (cause) {
      setError({ message: "admin.events.participants.loadMoreError", cause })
    } finally {
      setLoadingMore(false)
    }
  }

  async function decide(item: Participant, decision: "approve" | "reject") {
    setBusyIDs((ids) => [...ids, item.UserID])
    try {
      await apiPost(`/api/events/${encodeURIComponent(eventID)}/participants/${encodeURIComponent(item.UserID)}/${decision}`, {})
      setItems((current) => filter === "1"
        ? current.filter((entry) => entry.UserID !== item.UserID)
        : current.map((entry) => entry.UserID === item.UserID ? { ...entry, Status: decision === "approve" ? 2 : 3, DecidedAt: new Date().toISOString() } : entry))
      setRejecting(null)
      toast.success(t(decision === "approve" ? "admin.events.participants.approved" : "admin.events.participants.rejected"))
    } catch (err) {
      if (decision === "reject") setRejectError(errorOr(err, t("admin.events.participants.rejectError")))
      else toast.error(errorOr(err, t("admin.events.participants.approveError")))
    } finally {
      setBusyIDs((ids) => ids.filter((id) => id !== item.UserID))
    }
  }

  return <Card><CardContent className="pt-5">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-base font-semibold text-foreground">{t("admin.events.participants.title")}</h3><p className="mt-1 text-sm text-muted-foreground">{t("admin.events.participants.description")}</p></div><SelectMenu value={filter} onChange={(value) => { setLoading(true); setItems([]); setCursor(""); setFilter(value) }} options={filters.map((option) => ({ value: option.value, label: t(option.labelKey) }))} disabled={loadingMore} ariaLabel={t("admin.events.participants.filterLabel")} className="w-48" /></div>
    {loading ? <LoadingArea compact label={t("admin.events.participants.loading")} /> : error && items.length === 0 ? <LoadError message={t(error.message)} error={error.cause} compact onRetry={() => { setLoading(true); setReloadKey((key) => key + 1) }} /> : items.length === 0 ? <EmptyState message={t(filter ? "admin.events.participants.notFound" : "admin.events.participants.empty")} compact /> : <ul className="divide-y divide-border">{items.map((item) => {
      const user = users[item.UserID]
      const name = nameOf(user, item.UserID)
      return <li key={item.UserID} className="flex flex-wrap items-center gap-3 py-3">
        <div className="min-w-0 flex-1"><Link className="break-words text-sm font-medium text-primary hover:underline" href={`/users/detail?id=${encodeURIComponent(item.UserID)}`}>{name}</Link>{user?.Email && user.Email !== name && <p className="break-all text-xs text-muted-foreground">{user.Email}</p>}</div>
        <span className="text-sm text-muted-foreground">{statusOf(item)}</span>
        {editable && item.Status === 1 && !isInvitation(item) && <div className="flex gap-2"><Button type="button" size="sm" busy={busyIDs.includes(item.UserID) && rejecting?.UserID !== item.UserID} busyLabel={t("busy.confirming")} disabled={busyIDs.includes(item.UserID)} onClick={() => void decide(item, "approve")} aria-label={t("admin.events.participants.approveName", { name })}>{t("admin.events.participants.approve")}</Button><Button type="button" size="sm" variant="outline" disabled={busyIDs.includes(item.UserID)} onClick={() => { setRejectError(""); setRejecting(item) }} aria-label={t("admin.events.participants.rejectName", { name })}>{t("admin.events.participants.reject")}</Button></div>}
      </li>
    })}</ul>}
    {error && items.length > 0 && !loading && <LoadError message={t(error.message)} error={error.cause} compact onRetry={() => void loadMore()} />}
    {cursor && !loading && !error && <Button type="button" variant="outline" size="sm" className="mt-4" busy={loadingMore} busyLabel={t("busy.loading")} onClick={() => void loadMore()}>{t("admin.events.participants.showMore")}</Button>}
    <ConfirmDialog open={!!rejecting} onCancel={() => { if (!rejecting || !busyIDs.includes(rejecting.UserID)) setRejecting(null) }} tone="danger"
      busy={!!rejecting && busyIDs.includes(rejecting.UserID)} busyLabel={t("busy.rejecting")} disabled={!!rejecting && busyIDs.includes(rejecting.UserID)} error={rejectError}
      title={t("admin.events.participants.rejectTitle")}
      description={rejecting ? t("admin.events.participants.rejectBody", { name: nameOf(users[rejecting.UserID], rejecting.UserID) }) : ""}
      cancelLabel={t("admin.events.dialog.cancel")} confirmLabel={t("admin.events.participants.rejectConfirm")}
      onConfirm={() => { if (rejecting) void decide(rejecting, "reject") }} />
  </CardContent></Card>
}
