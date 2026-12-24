"use client"
import { useT } from "@/i18n/useT"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { apiGet, apiPut } from "@/api/client"
import { errorOr } from "@/i18n/apiError"
import { Switch } from "@/components/ui/switch"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { notifChannelLabel, notifTypeLabel } from "@/utils/notifType"
import { LoadingArea } from "@/components/ui/spinner"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { toast } from "@/components/ui/toast"
import { useRole } from "@/lib/useRole"
import { SignalDefaultsSection } from "@/components/notifications/SignalDefaultsSection"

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

  let globalSettings: ReactNode
  if (error) {
    globalSettings = <LoadError message={t("admin.notif.loadError")} error={error.cause} onRetry={() => { setError(null); setLoading(true); setAttempt((key) => key + 1) }} />
  } else if (loading) {
    globalSettings = <LoadingArea label={t("admin.loading")} />
  } else if (rows.length === 0) {
    globalSettings = <EmptyState picture="table" message={t("admin.notif.settings.empty")} />
  } else {
    globalSettings = (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
              <th className="px-3 py-2 font-medium">{t("admin.notif.settings.type")}</th>
              <th className="px-3 py-2 font-medium">{t("admin.notif.settings.channel")}</th>
              <th className="px-3 py-2 font-medium text-center">{t("admin.notif.settings.enabled")}</th>
              <th className="px-3 py-2 font-medium text-center">{t("admin.notif.settings.userCanChange")}</th>
              <th className="px-3 py-2 font-medium text-center">{t("admin.notif.settings.userDefault")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={rowKey(s)} className="border-b border-border/50">
                <td className="px-3 py-2 font-medium text-foreground">{notifTypeLabel(s.NotificationType)}</td>
                <td className="px-3 py-2 text-muted-foreground">{notifChannelLabel(s.Channel)}</td>
                <td className="px-3 py-2 text-center"><Switch checked={s.Enabled} disabled={!canWrite} aria-label={switchLabel(s, "enabled")} onCheckedChange={(v) => { if (!v && CRITICAL_TYPES.has(s.NotificationType)) setConfirmOff(s); else toggle(s, "Enabled", v) }} /></td>
                <td className="px-3 py-2 text-center"><Switch checked={s.UserCanChange} disabled={!canWrite} aria-label={switchLabel(s, "userCanChange")} onCheckedChange={(v) => toggle(s, "UserCanChange", v)} /></td>
                <td className="px-3 py-2 text-center"><Switch checked={s.UserDefault} disabled={!canWrite} aria-label={switchLabel(s, "userDefault")} onCheckedChange={(v) => toggle(s, "UserDefault", v)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <div className="space-y-3 pt-4">
      {globalSettings}
      <ConfirmDialog open={confirmOff !== null} onCancel={() => setConfirmOff(null)} tone="danger"
        title={t("admin.notif.settings.critical.title", { type: confirmOff ? notifTypeLabel(confirmOff.NotificationType) : "", channel: confirmOff ? notifChannelLabel(confirmOff.Channel) : "" })}
        description={t("admin.notif.settings.critical.body")} confirmLabel={t("admin.notif.settings.critical.confirm")}
        onConfirm={() => { if (confirmOff) toggle(confirmOff, "Enabled", false); setConfirmOff(null) }} />
      <SignalDefaultsSection />
    </div>
  )
}
