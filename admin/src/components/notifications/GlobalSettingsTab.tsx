"use client"
import { useT } from "@/i18n/useT"
import { useMemo, useState } from "react"
import { apiGet, apiPut } from "@/api/client"
import { Switch } from "@/components/ui/switch"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { IndexTable } from "@ui/table/IndexTable"
import type { FilterDef } from "@ui/table/filters"
import { localFacets, localPage, matchChoice, type LocalSpec } from "@ui/table/localList"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import { useRowSaves } from "@ui/table/useRowSaves"
import { useRole } from "@/lib/useRole"
import { notifChannelLabel, notifTypeLabel } from "@/utils/notifType"

type Setting = {
  NotificationType: string
  Channel: string
  Enabled: boolean
  UserCanChange: boolean
  UserDefault: boolean
}
type Flag = "Enabled" | "UserCanChange" | "UserDefault"

// Without these messages people cannot sign up, sign in or get an invitation: turning one off asks first.
const CRITICAL_TYPES = new Set(["continue_registration", "email_confirmation", "password_reset", "user_invitation", "account_exists"])
const COLUMNS = [{ key: "type", width: 340 }, { key: "channel", width: 160 }, { key: "enabled", width: 130 }, { key: "userCanChange", width: 230 }, { key: "userDefault", width: 220 }]
const FLAGS: { key: string; field: Flag }[] = [{ key: "enabled", field: "Enabled" }, { key: "userCanChange", field: "UserCanChange" }, { key: "userDefault", field: "UserDefault" }]

const rowKey = (s: Setting) => `${s.NotificationType}::${s.Channel}`
const label = (s: Setting) => notifTypeLabel(s.NotificationType)
const onOff = (value: boolean) => (value ? "on" : "off")
const read = async () => (await apiGet<Setting[] | null>("/api/notifications/settings/global")) ?? []

const SPEC: LocalSpec<Setting> = {
  search: label,
  sort: { type: label, channel: (s) => notifChannelLabel(s.Channel), enabled: (s) => Number(s.Enabled), userCanChange: (s) => Number(s.UserCanChange), userDefault: (s) => Number(s.UserDefault) },
  match: {
    channel: (s, cond) => matchChoice([s.Channel], cond),
    enabled: (s, cond) => matchChoice([onOff(s.Enabled)], cond),
    userCanChange: (s, cond) => matchChoice([onOff(s.UserCanChange)], cond),
    userDefault: (s, cond) => matchChoice([onOff(s.UserDefault)], cond),
  },
}

/** The messages of the platform: which channel sends each one and what the person may change. */
export function GlobalSettingsTab() {
  const t = useT()
  const canWrite = useRole().can("notifications.settings.write")
  const [confirmOff, setConfirmOff] = useState<Setting | null>(null)
  const saves = useRowSaves<Setting>(rowKey, (row) => apiPut("/api/notifications/settings/global", row))
  const defs = useMemo<FilterDef[]>(() => [
    { key: "channel", label: t("admin.notif.settings.channel"), type: "choice", ops: ["in"], options: ["email", "in_app"].map((value) => ({ value, label: notifChannelLabel(value) })) },
    ...FLAGS.map(({ key }): FilterDef => ({ key, label: t(`admin.notif.settings.${key}`), type: "choice", ops: ["in"], options: ["on", "off"].map((value) => ({ value, label: t(`admin.notif.settings.${value}`) })) })),
  ], [t])
  const list = useIndexList<Setting>({
    table: "admin.notif.settings", columns: COLUMNS, identity: "type", defs, defaultSort: { key: "type", dir: "asc" }, rowId: rowKey,
    fetch: async (query) => { await saves.settled(); const all = await read(); saves.remember(all, rowKey); return localPage(all, query, SPEC) },
  })
  const toggle = (s: Setting, field: Flag, value: boolean) => saves.change(list.patch, s, { [field]: value })
  const switchLabel = (s: Setting, flag: string) => t("admin.notif.settings.switchLabel", { type: label(s), channel: notifChannelLabel(s.Channel), flag: t(`admin.notif.settings.${flag}`) })
  const columns: ColumnDef<Setting>[] = [
    { key: "type", label: t("admin.notif.settings.type"), sort: "type", width: 340, cell: label },
    { key: "channel", label: t("admin.notif.settings.channel"), sort: "channel", width: 160, dim: true, phone: "end", cell: (s) => notifChannelLabel(s.Channel) },
    ...FLAGS.map(({ key, field }): ColumnDef<Setting> => ({ key, label: t(`admin.notif.settings.${key}`), sort: key, firstDesc: true, width: COLUMNS.find((c) => c.key === key)!.width,
      // On a phone every switch takes a line of its own and says what it switches.
      phone: "sub",
      cell: (s) => <span className="notif-flag"><span aria-hidden="true" className="notif-flag__name">{t(`admin.notif.settings.${key}`)}</span><Switch checked={s[field]} disabled={!canWrite} aria-label={switchLabel(s, key)} onCheckedChange={(v) => { if (field === "Enabled" && !v && CRITICAL_TYPES.has(s.NotificationType)) setConfirmOff(s); else toggle(s, field, v) }} /></span> })),
  ]

  return <>
    <IndexTable<Setting> bare list={list} columns={columns} identity="type" title={t("admin.notif.settings.tabPlatform")} rowId={rowKey} rowLabel={label} defs={defs}
      facets={async (def, others) => localFacets(await read(), def, others, SPEC)}
      searchLabel={t("admin.notif.settings.search")} emptyLabel={t("admin.notif.settings.notFound")} emptyInitialLabel={t("admin.notif.settings.empty")} errorLabel={t("admin.notif.loadError")} actionsLabel={t("admin.notif.logs.actions")} />
    <ConfirmDialog open={confirmOff !== null} onCancel={() => setConfirmOff(null)} tone="danger"
      title={t("admin.notif.settings.critical.title", { type: confirmOff ? label(confirmOff) : "", channel: confirmOff ? notifChannelLabel(confirmOff.Channel) : "" })}
      description={t("admin.notif.settings.critical.body")} confirmLabel={t("admin.notif.settings.critical.confirm")}
      onConfirm={() => { if (confirmOff) toggle(confirmOff, "Enabled", false); setConfirmOff(null) }} />
  </>
}
