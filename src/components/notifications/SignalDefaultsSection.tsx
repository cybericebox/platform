"use client"

/**
 * SignalDefaultsSection.tsx — platform default subscription for Event-scoped
 * signals (Task 13). One row per Event-scoped signal type, with an Email and
 * an In-app switch. Every Event inherits these defaults until it overrides a
 * (signal, channel) pair. Defaults are seeded disabled — this is how the
 * platform turns them on. Audience is shown read-only (not editable here).
 *
 * The second tab of the notification settings page.
 */

import { useT } from "@/i18n/useT"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { useEffect, useRef, useState } from "react"
import { errorOr } from "@/i18n/apiError"
import { Switch } from "@/components/ui/switch"
import { notifTypeLabel, notifChannelLabel, notifAudienceLabel } from "@/utils/notifType"
import { TableState, TableWrap, Th } from "@/components/common/DsTable"
import { SearchInput } from "@/components/ui/search-input"
import { toast } from "@/components/ui/toast"
import { useRole } from "@/lib/useRole"
import { listSignalDefaults, updateSignalDefault, type SignalDefault } from "@/api/notifications/signalDefaults"

type Row = {
  signalType: string
  email?: SignalDefault
  inApp?: SignalDefault
}

// Groups the flat (SignalType, Channel) list into one row per SignalType,
// preserving the order types first appear in, regardless of how the API
// interleaves email/in_app entries.
function groupBySignalType(items: SignalDefault[]): Row[] {
  const order: string[] = []
  const bySignal = new Map<string, Row>()
  for (const item of items) {
    let row = bySignal.get(item.SignalType)
    if (!row) {
      row = { signalType: item.SignalType }
      bySignal.set(item.SignalType, row)
      order.push(item.SignalType)
    }
    if (item.Channel === "email") row.email = item
    else if (item.Channel === "in_app") row.inApp = item
  }
  return order.map((signalType) => bySignal.get(signalType) as Row)
}

const rowKey = (d: SignalDefault) => `${d.SignalType}::${d.Channel}`

export function SignalDefaultsSection() {
  const t = useT()
  const canWrite = useRole().can("notifications.settings.write")
  const [items, setItems] = useCachedState<SignalDefault[]>("notifications:signals", [])
  const [loading, setLoading] = useState(() => !hasCached("notifications:signals"))
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState("")
  // Saves run one after another; the switches react at once and are never disabled by a pending save.
  // latest is set together with items, so a click right after the load never sees an empty list.
  const latest = useRef<SignalDefault[]>(items)
  const queue = useRef<Promise<void>>(Promise.resolve())

  useEffect(() => {
    let cancelled = false
    listSignalDefaults()
      .then((d) => {
        if (cancelled) return
        latest.current = d ?? []
        setItems(latest.current)
      })
      .catch((cause) => { if (!cancelled) setError({ cause }) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [attempt, setItems])

  function setEnabled(key: string, enabled: boolean) {
    const next = latest.current.map((i) => (rowKey(i) === key ? { ...i, Enabled: enabled } : i))
    latest.current = next
    setItems(next)
  }

  function toggle(current: SignalDefault, enabled: boolean) {
    const key = rowKey(current)
    const previous = latest.current.find((i) => rowKey(i) === key)?.Enabled ?? current.Enabled
    setEnabled(key, enabled) // optimistic
    queue.current = queue.current.then(async () => {
      const wanted = latest.current.find((i) => rowKey(i) === key)
      if (!wanted) return
      try {
        const saved = await updateSignalDefault(wanted)
        // Apply the server answer only when no newer change is waiting and it differs from what is shown.
        const shown = latest.current.find((i) => rowKey(i) === key)
        if (shown === wanted && JSON.stringify(saved) !== JSON.stringify(shown)) {
          const next = latest.current.map((i) => (rowKey(i) === key ? saved : i))
          latest.current = next
          setItems(next)
        }
        toast.success(t("admin.notif.signalDefaults.saved"))
      } catch (err) {
        toast.error(errorOr(err, t("admin.notif.settings.saveError")))
        if (latest.current.find((i) => rowKey(i) === key)?.Enabled === enabled) setEnabled(key, previous)
      }
    })
  }

  const rows = groupBySignalType(items)
  const needle = search.trim().toLocaleLowerCase()
  const shown = rows.filter((row) => notifTypeLabel(row.signalType).toLocaleLowerCase().includes(needle))
  const state = error ? "error" : loading ? "loading" : shown.length === 0 ? "empty" : null

  return <TableWrap fill label={t("admin.notif.signalDefaults.title")} rows={10} className="min-h-0"
    toolbar={<SearchInput value={search} onChange={setSearch} label={t("admin.notif.settings.search")} />}
    footer={<span className="text-sm text-muted-foreground">{t("admin.table.totalCount", { total: shown.length })}</span>}>
    <table className="ib-table" aria-label={t("admin.notif.signalDefaults.title")}>
      <thead><tr>
        <Th>{t("admin.notif.settings.type")}</Th><Th>{t("admin.notif.channel.email")}</Th><Th>{t("admin.notif.channel.in_app")}</Th><Th>{t("admin.notif.signalDefaults.colAudience")}</Th>
      </tr></thead>
      {state ? <TableState colSpan={4} kind={state} error={error?.cause} onRetry={() => { setError(null); setLoading(true); setAttempt((key) => key + 1) }} picture={needle ? "search" : "table"} onReset={needle ? () => setSearch("") : undefined}
        message={t(state === "error" ? "admin.notif.loadError" : needle ? "admin.table.nothingFound" : "admin.notif.settings.empty")} /> : <tbody>
            {shown.map((row) => {
              const label = notifTypeLabel(row.signalType)
              const emailItem = row.email
              const inAppItem = row.inApp
              const audienceKind = emailItem?.Audience?.kind ?? inAppItem?.Audience?.kind
              return (
                <tr key={row.signalType} >
                  <td className="ib-table__primary">{label}</td>
                  <td>
                    {emailItem && (
                      <Switch
                        checked={emailItem.Enabled}
                        disabled={!canWrite}
                        aria-label={`${label} — ${notifChannelLabel("email")}`}
                        onCheckedChange={(v) => void toggle(emailItem, v)}
                      />
                    )}
                  </td>
                  <td>
                    {inAppItem && (
                      <Switch
                        checked={inAppItem.Enabled}
                        disabled={!canWrite}
                        aria-label={`${label} — ${notifChannelLabel("in_app")}`}
                        onCheckedChange={(v) => void toggle(inAppItem, v)}
                      />
                    )}
                  </td>
                  <td className="ib-table__dim">
                    {audienceKind ? notifAudienceLabel(audienceKind) : "—"}
                  </td>
                </tr>
              )
            })}
          </tbody>}
    </table>
  </TableWrap>
}
