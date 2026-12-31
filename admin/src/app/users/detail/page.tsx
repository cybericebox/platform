"use client"
import { useT } from "@/i18n/useT"
import { useCachedState } from "@/lib/pageCache"
import { Suspense, useEffect, useRef, useState } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { apiGet, apiPatch, apiDelete } from "@/api/client"
import { endUserSessions, resendInvitation } from "@/api/users"
import { t } from "@/i18n/t"
import { errorOr, localizedError } from "@/i18n/apiError"
import { useRole, type Role } from "@/lib/useRole"
import { assignableRoles } from "@/lib/assignableRoles"
import { Ban, History, LogOut, Mail, Plus, Trash2 } from "lucide-react"
import { GrantsTable } from "@/components/access/GrantsTable"
import { useAccess, useManagesAccounts } from "@/lib/access"
import { roleLabel } from "@/lib/roles"
import { Avatar } from "@/components/ui/avatar"
import { PageMenu } from "@/components/ui/page-menu"
import { PageTabs, usePageTab } from "@/components/ui/page-tabs"
import { Participations } from "@/components/users/Participations"
import { RoleBadge, StatusBadge } from "@/components/users/RoleStatusBadge"
import { Button } from "@/components/ui/button"
import { SelectMenu } from "@ui/controls/select-menu"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { LoadingArea } from "@/components/ui/spinner"
import { NotFoundBlock } from "@/components/ErrorPage"
import { LoadError } from "@/components/ui/load-error"
import { PageHeader } from "@/components/ui/page-header"
import { formatListDate, formatListDateTime } from "@/lib/locale"
import { isUnsetDate } from "@/lib/dates"
import { toast } from "@/components/ui/toast"

type UserDetail = {
  ID: string
  FirstName: string
  LastName: string
  Email: string
  Role: string
  Status: string
  EmailConfirmed: boolean
  Picture: string
  SignInMethods: string[]
  LastSeen: string
  CreatedAt: string
}

function fullName(u: UserDetail): string {
  const n = `${u.FirstName ?? ""} ${u.LastName ?? ""}`.trim()
  return n || u.Email
}

type Pending = { kind: "role"; role: string } | { kind: "block" }

// Higher rank = more rights; a change up is a grant (primary button), a change down takes rights away (danger).
const ROLE_RANK: Record<string, number> = { user: 0, admin_viewer: 1, admin: 2, super_admin: 3 }

const usersCrumb = () => ({ label: t("admin.nav.users"), href: "/users" })

const TABS = ["about", "events", "rights"] as const
const KEEP = ["id"]

function isNotFound(error: unknown): boolean {
  return !!error && typeof error === "object" && "status" in error && error.status === 404
}

function Detail() {
  const t = useT()
  const params = useSearchParams()
  const id = params.get("id") ?? ""
  const router = useRouter()
  const { can, me, role: callerRole } = useRole()
  const access = useAccess()
  const manages = useManagesAccounts()
  const byAccess = access.status === "ready"
  const seesRoles = byAccess && access.has("roles.view")

  const [user, setUser] = useCachedState<UserDetail | null>(`user:${id}`, null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    let active = true
    apiGet<UserDetail>(`/api/users/${id}`)
      .then((data) => { if (active) setUser(data) })
      .catch((error) => { if (active) { setNotFound(isNotFound(error)); setLoadError(isNotFound(error) ? null : { cause: error }) } })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id, reloadKey, setUser])

  const [tab, setTab] = usePageTab(TABS, KEEP)
  const [granting, setGranting] = useState(false)

  const [endingSessions, setEndingSessions] = useState(false)
  const [sessionsBusy, setSessionsBusy] = useState(false)
  const [sessionsError, setSessionsError] = useState<string | null>(null)
  const [resendBusy, setResendBusy] = useState(false)
  async function endSessions() {
    setSessionsBusy(true)
    setSessionsError(null)
    try {
      await endUserSessions(id)
      toast.success(t("admin.userDetail.sessionsEnded"))
      setEndingSessions(false)
    } catch (err) {
      setSessionsError(errorOr(err, t("admin.userDetail.actionError")))
    } finally {
      setSessionsBusy(false)
    }
  }
  async function resend() {
    setResendBusy(true)
    try {
      await resendInvitation(id)
      toast.success(t("admin.users.resend.done", { email: user?.Email ?? "" }))
    } catch (err) {
      toast.error(errorOr(err, t("admin.users.resend.error")))
    } finally {
      setResendBusy(false)
    }
  }

  // Unblocking is instant and optimistic; saves run one after another and never disable a control.
  const saveQueue = useRef<Promise<void>>(Promise.resolve())
  function save(patch: Partial<Pick<UserDetail, "Role" | "Status">>, path: "role" | "status", body: Record<string, string>, successKey: string) {
    setUser((current) => (current ? { ...current, ...patch } : current))
    saveQueue.current = saveQueue.current.then(async () => {
      try {
        await apiPatch(`/api/users/${id}/${path}`, body)
        toast.success(t(successKey))
      } catch (err) {
        toast.error(errorOr(err, t("admin.userDetail.actionError")))
        // Roll back by re-reading the user silently: no loader, the page keeps its content.
        try { setUser(await apiGet<UserDetail>(`/api/users/${id}`)) } catch { /* keep the shown value */ }
      }
    })
  }
  const setStatus = (status: string) => save({ Status: status }, "status", { Status: status }, "admin.userDetail.statusChanged")

  // A role change and a block change rights, so they wait for a ConfirmDialog and apply only after the server agrees.
  const [pending, setPending] = useState<Pending | null>(null)
  const [pendingBusy, setPendingBusy] = useState(false)
  const [pendingError, setPendingError] = useState<string | null>(null)
  function ask(next: Pending) { setPendingError(null); setPending(next) }
  function closePending() { if (!pendingBusy) { setPending(null); setPendingError(null) } }
  async function applyPending() {
    if (!pending) return
    setPendingBusy(true)
    setPendingError(null)
    try {
      if (pending.kind === "role") {
        await apiPatch(`/api/users/${id}/role`, { Role: pending.role })
        setUser((current) => (current ? { ...current, Role: pending.role } : current))
        toast.success(t("admin.userDetail.roleChanged"))
      } else {
        await apiPatch(`/api/users/${id}/status`, { Status: "blocked" })
        setUser((current) => (current ? { ...current, Status: "blocked" } : current))
        toast.success(t("admin.userDetail.statusChanged"))
      }
      setPending(null)
    } catch (err) {
      setPendingError(errorOr(err, t("admin.userDetail.actionError")))
    } finally {
      setPendingBusy(false)
    }
  }
  async function remove() {
    setDeleteBusy(true)
    setDeleteError(null)
    try {
      await apiDelete(`/api/users/${id}`)
      toast.success(t("admin.userDetail.deleted"))
      router.push("/users")
    } catch (err) { setDeleteError(localizedError(err)); setDeleteBusy(false) }
  }

  if (loading && !user && id) {
    return <LoadingArea className="h-full" label={t("admin.loading")} />
  }
  if (loadError) {
    return (
      <div className="flex h-full flex-col">
        <PageHeader title={t("admin.nav.users")} crumbs={[usersCrumb()]} />
        <LoadError message={t("admin.userDetail.loadError")} error={loadError.cause} className="flex-1" onRetry={() => { setLoading(true); setLoadError(null); setReloadKey((k) => k + 1) }} />
      </div>
    )
  }
  if (notFound || !user) {
    return (
      <div className="flex h-full flex-col">
        <PageHeader title={t("admin.nav.users")} crumbs={[usersCrumb()]} />
        <NotFoundBlock title={t("admin.userDetail.notFound")} />
      </div>
    )
  }

  // UI-only self-guard; the backend independently enforces this boundary.
  const isSelf = !!me && me.ID === user.ID
  // Only a higher role manages a role (backend rbac.CanManageAccount): an admin sees no actions on an admin,
  // admin_viewer or super_admin account.
  const protectedAccount = !manages(user)
  const name = fullName(user)
  const canRole = !byAccess && can("users.role.write")
  const canStatus = can("users.status.write") && (user.Status === "active" || user.Status === "blocked")
  const canDelete = can("users.delete")
  const canSessions = can("users.status.write")
  const canResend = can("users.invite") && user.Status === "incomplete"
  const raising = pending?.kind === "role" && (ROLE_RANK[pending.role] ?? 0) > (ROLE_RANK[user.Role] ?? 0)
  const pendingRole = pending?.kind === "role" ? roleLabel(pending.role) : ""

  const acts = !isSelf && !protectedAccount
  const canGrant = seesRoles && access.has("roles.grant") && !isSelf
  const blocked = user.Status === "blocked"

  return (
    <div className="ib-index ib-show-title">
      <PageHeader onTitleLine="always" title={name} crumbs={[usersCrumb(), { label: name }]} sub={name === user.Email ? undefined : user.Email}
        badge={<>{!byAccess && <RoleBadge role={user.Role} />}<StatusBadge status={user.Status} /></>}
        actions={<>
          <PageMenu items={[
            { label: t("admin.userDetail.auditLink"), icon: History, href: `/logs/audit?f.actor=in:${encodeURIComponent(user.ID)}` },
            acts && canResend && !resendBusy && { label: t("admin.userDetail.resendInvitation"), icon: Mail, onSelect: () => void resend() },
            acts && canSessions && { label: t("admin.userDetail.endSessions"), icon: LogOut, onSelect: () => access.act("users.status", () => { setSessionsError(null); setEndingSessions(true) }) },
            acts && canStatus && !blocked && { label: t("admin.userDetail.block"), icon: Ban, danger: true, onSelect: () => access.act("users.status", () => ask({ kind: "block" })) },
            acts && canDelete && { label: t("admin.userDetail.delete"), icon: Trash2, danger: true, onSelect: () => access.act("users.delete", () => { setDeleteError(null); setDeleting(true) }) },
          ]} />
          {acts && canStatus && blocked && <Button variant="outline" onClick={() => access.act("users.status", () => setStatus("active"))}>{t("admin.userDetail.unblock")}</Button>}
          {tab === "rights" && canGrant && <Button onClick={() => access.act("roles.grant", () => setGranting(true))}><Plus aria-hidden="true" className="h-4 w-4" />{t("admin.access.grants.add")}</Button>}
        </>} />

      <PageTabs value={tab === "rights" && !seesRoles ? "about" : tab} onChange={setTab} label={t("admin.userDetail.tabs")} tabs={[
        { value: "about", label: t("admin.userDetail.about"), content: <div className="space-y-4">
          <div className="flex flex-wrap items-start gap-6 rounded-lg border border-border bg-card p-5">
            <Avatar picture={user.Picture} firstName={user.FirstName} lastName={user.LastName} email={user.Email} size="lg" />
            <dl className="grid min-w-0 flex-1 grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label={t("admin.userDetail.signInMethods")}>
                {user.SignInMethods.length ? user.SignInMethods.map((m) => t(`admin.method.${m}`)).join(", ") : "—"}
              </Field>
              <Field label={t("admin.userDetail.emailConfirmed")}>{user.EmailConfirmed ? t("admin.userDetail.yes") : t("admin.userDetail.no")}</Field>
              <Field label={t("admin.userDetail.lastSeen")}>
                {!isUnsetDate(user.LastSeen) ? <time dateTime={user.LastSeen}>{formatListDateTime(user.LastSeen)}</time> : t("admin.userDetail.never")}
              </Field>
              <Field label={t("admin.userDetail.created")}>{user.CreatedAt ? <time dateTime={user.CreatedAt}>{formatListDate(user.CreatedAt)}</time> : "—"}</Field>
              {acts && canRole && <Field label={t("admin.userDetail.changeRole")}>
                <SelectMenu
                  value={user.Role}
                  onChange={(role) => { if (role !== user.Role) ask({ kind: "role", role }) }}
                  options={Array.from(new Set([user.Role, ...assignableRoles(can, callerRole, user.Role as Role)])).map((r) => ({ value: r, label: roleLabel(r) }))}
                  ariaLabel={t("admin.userDetail.changeRole")}
                  className="w-48"
                />
              </Field>}
            </dl>
          </div>
          {(isSelf || protectedAccount) && <p className="text-sm text-muted-foreground">{t(isSelf ? "admin.userDetail.selfNote" : "admin.userDetail.protectedAccount")}</p>}
        </div> },
        { value: "events", label: t("admin.userDetail.participations"), content: <Participations userID={user.ID} /> },
        ...(seesRoles ? [{ value: "rights" as const, label: t("admin.access.tab.rights"),
          content: <GrantsTable subject={{ type: "user", id }} own={isSelf} adding={granting} onAdding={setGranting} onChanged={access.reload} /> }] : []),
      ]} />

      <ConfirmDialog open={deleting} onCancel={() => setDeleting(false)} tone="danger" busy={deleteBusy} busyLabel={t("busy.deleting")}
        title={t("admin.userDetail.deleteConfirmTitle", { name })} description={t("admin.userDetail.deleteConfirmBody")}
        cancelLabel={t("admin.userDetail.cancel")} confirmLabel={t("admin.userDetail.deleteConfirm")}
        error={deleteError} onConfirm={() => void remove()} />

      <ConfirmDialog open={endingSessions} onCancel={() => { if (!sessionsBusy) setEndingSessions(false) }} tone="danger" busy={sessionsBusy} busyLabel={t("busy.endingSessions")}
        title={t("admin.userDetail.endSessionsConfirm.title", { name })} description={t("admin.userDetail.endSessionsConfirm.body")}
        confirmLabel={t("admin.userDetail.endSessionsConfirm.confirm")} error={sessionsError} onConfirm={() => void endSessions()} />

      <ConfirmDialog open={pending !== null} onCancel={closePending} busy={pendingBusy}
        tone={pending?.kind === "role" && raising ? "default" : "danger"}
        busyLabel={t(pending?.kind === "block" ? "busy.blocking" : "busy.changingRole")}
        title={pending?.kind === "block" ? t("admin.userDetail.blockConfirm.title", { name })
          : t(raising ? "admin.userDetail.roleConfirm.raiseTitle" : "admin.userDetail.roleConfirm.lowerTitle", { name, role: pendingRole })}
        description={pending?.kind === "block" ? t("admin.userDetail.blockConfirm.body")
          : t(raising ? "admin.userDetail.roleConfirm.raiseBody" : "admin.userDetail.roleConfirm.lowerBody", { role: pendingRole, current: roleLabel(user.Role) })}
        cancelLabel={t("admin.userDetail.cancel")}
        confirmLabel={t(pending?.kind === "block" ? "admin.userDetail.block" : "admin.userDetail.roleConfirm.confirm")}
        error={pendingError} onConfirm={() => void applyPending()} />
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm text-foreground">{children}</dd></div>
}

export default function Page() {
  const t = useT()
  return (
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}>
      <Detail />
    </Suspense>
  )
}
