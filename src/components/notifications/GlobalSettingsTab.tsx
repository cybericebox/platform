"use client"
import { useT } from "@/i18n/useT"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { useEffect, useRef, useState } from "react"
import { apiGet, apiPut } from "@/api/client"
import { errorOr } from "@/i18n/apiError"
import { Switch } from "@/components/ui/switch"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { notifChannelLabel, notifTypeLabel } from "@/utils/notifType"
import { TableState, TableWrap, Th } from "@/components/common/DsTable"
import { SearchInput } from "@/components/ui/search-input"
import { toast } from "@/components/ui/toast"
import { useRole } from "@/lib/useRole"

type Setting = {
  NotificationType: string
  Channel: string
  Enabled: boolean
  UserCanChange: boolean
  UserDefault: boolean
}

// Without these messages people cannot sign up, sign in or get an invitation: turning one off asks first.
const CRITICAL_TYPES = new Set(["continue_registration", "email_confirmation", "password_reset", "user_invitation", "account_exists"])

const rowKey = (s: Setting) => `${s.NotificationType}::${s.Channel}`

export function GlobalSettingsTab() {
  const t = useT()
  const canWrite = useRole().can("notifications.settings.write")
  const [rows, setRows] = useCachedState<Setting[]>("notifications:global", [])
  const [loading, setLoading] = useState(() => !hasCached("notifications:global"))
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState("")
  // Saves run one after another; the switches react at once and are never disabled by a pending save.
  // latest is set together with rows, so a click right after the load never sees an empty list.
  const latest = useRef<Setting[]>(rows)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const [confirmOff, setConfirmOff] = useState<Setting | null>(null)

  useEffect(() => {
    let cancelled = false
    apiGet<Setting[]>("/api/notifications/settings/global")
      .then((d) => {
        if (cancelled) return
        latest.current = d ?? []
        setRows(latest.current)
      })
      .catch((cause) => { if (!cancelled) setError({ cause }) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [attempt, setRows])

  function patchRow(key: string, field: "Enabled" | "UserCanChange" | "UserDefault", value: boolean) {
    const next = latest.current.map((r) => (rowKey(r) === key ? { ...r, [field]: value } : r))
    latest.current = next
    setRows(next)
  }

  const switchLabel = (s: Setting, flag: string) => t("admin.notif.settings.switchLabel", { type: notifTypeLabel(s.NotificationType), channel: notifChannelLabel(s.Channel), flag: t(`admin.notif.settings.${flag}`) })

  function toggle(s: Setting, field: "Enabled" | "UserCanChange" | "UserDefault", value: boolean) {
    const key = rowKey(s)
    const previous = latest.current.find((r) => rowKey(r) === key)?.[field] ?? s[field]
    patchRow(key, field, value) // optimistic
    queue.current = queue.current.then(async () => {
      const wanted = latest.current.find((r) => rowKey(r) === key)
      if (!wanted) return
      try {
        await apiPut("/api/notifications/settings/global", wanted)
      } catch (err) {
        toast.error(errorOr(err, t("admin.notif.settings.saveError")))
        // Roll back only this field, and only if the user has not changed it again since.
        if (latest.current.find((r) => rowKey(r) === key)?.[field] === value) patchRow(key, field, previous)
      }
    })
  }

  const needle = search.trim().toLocaleLowerCase()
  const shown = rows.filter((s) => notifTypeLabel(s.NotificationType).toLocaleLowerCase().includes(needle))
  const state = error ? "error" : loading ? "loading" : shown.length === 0 ? "empty" : null

  return <>
    <TableWrap fill label={t("admin.notif.settings.tabPlatform")} rows={10} className="min-h-0"
      toolbar={<SearchInput value={search} onChange={setSearch} label={t("admin.notif.settings.search")} />}
      footer={<span className="text-sm text-muted-foreground">{t("admin.table.totalCount", { total: shown.length })}</span>}>
      <table className="ib-table" aria-label={t("admin.notif.settings.tabPlatform")}>
        <thead><tr>{["type", "channel", "enabled", "userCanChange", "userDefault"].map((column) => <Th key={column}>{t(`admin.notif.settings.${column}`)}</Th>)}</tr></thead>
        {state ? <TableState colSpan={5} kind={state} error={error?.cause} onRetry={() => { setError(null); setLoading(true); setAttempt((key) => key + 1) }} picture={needle ? "search" : "table"} onReset={needle ? () => setSearch("") : undefined}
          message={t(state === "error" ? "admin.notif.loadError" : needle ? "admin.table.nothingFound" : "admin.notif.settings.empty")} /> : <tbody>
          {shown.map((s) => (
            <tr key={rowKey(s)}>
              <td className="ib-table__primary">{notifTypeLabel(s.NotificationType)}</td>
              <td className="ib-table__dim">{notifChannelLabel(s.Channel)}</td>
              <td><Switch checked={s.Enabled} disabled={!canWrite} aria-label={switchLabel(s, "enabled")} onCheckedChange={(v) => { if (!v && CRITICAL_TYPES.has(s.NotificationType)) setConfirmOff(s); else toggle(s, "Enabled", v) }} /></td>
              <td><Switch checked={s.UserCanChange} disabled={!canWrite} aria-label={switchLabel(s, "userCanChange")} onCheckedChange={(v) => toggle(s, "UserCanChange", v)} /></td>
              <td><Switch checked={s.UserDefault} disabled={!canWrite} aria-label={switchLabel(s, "userDefault")} onCheckedChange={(v) => toggle(s, "UserDefault", v)} /></td>
            </tr>
          ))}
        </tbody>}
      </table>
    </TableWrap>
      <ConfirmDialog open={confirmOff !== null} onCancel={() => setConfirmOff(null)} tone="danger"
        title={t("admin.notif.settings.critical.title", { type: confirmOff ? notifTypeLabel(confirmOff.NotificationType) : "", channel: confirmOff ? notifChannelLabel(confirmOff.Channel) : "" })}
        description={t("admin.notif.settings.critical.body")} confirmLabel={t("admin.notif.settings.critical.confirm")}
        onConfirm={() => { if (confirmOff) toggle(confirmOff, "Enabled", false); setConfirmOff(null) }} />
  </>
}
