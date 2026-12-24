"use client"

import { useT } from "@/i18n/useT"
import { useMemo } from "react"
import { listSignalDefaults, updateSignalDefault, type SignalDefault } from "@/api/notifications/signalDefaults"
import { Switch } from "@/components/ui/switch"
import { IndexTable } from "@/components/table/IndexTable"
import type { FilterDef } from "@/components/table/filters"
import { localFacets, localPage, matchChoice, type LocalSpec } from "@/components/table/localList"
import { useIndexList, type ColumnDef } from "@/components/table/useIndexList"
import { useRowSaves } from "@/components/table/useRowSaves"
import { useRole } from "@/lib/useRole"
import { notifAudienceLabel, notifChannelLabel, notifTypeLabel } from "@/utils/notifType"

type Row = { signalType: string; email?: SignalDefault; inApp?: SignalDefault }

const COLUMNS = [{ key: "type", width: 340 }, { key: "email", width: 150 }, { key: "inApp", width: 170 }, { key: "audience", width: 240 }]
const CHANNELS = [{ key: "email", channel: "email" }, { key: "inApp", channel: "in_app" }] as const

const rowKey = (row: Row) => row.signalType
const label = (row: Row) => notifTypeLabel(row.signalType)
const audience = (row: Row) => { const kind = row.email?.Audience?.kind ?? row.inApp?.Audience?.kind; return kind ? notifAudienceLabel(kind) : "—" }
const state = (item?: SignalDefault) => (item ? [item.Enabled ? "on" : "off"] : [])

/** One row per message, whatever the order of its channels in the answer. */
async function read(): Promise<Row[]> {
  const rows = new Map<string, Row>()
  for (const item of (await listSignalDefaults()) ?? []) {
    const row = rows.get(item.SignalType) ?? { signalType: item.SignalType }
    rows.set(item.SignalType, item.Channel === "email" ? { ...row, email: item } : item.Channel === "in_app" ? { ...row, inApp: item } : row)
  }
  return [...rows.values()]
}

const SPEC: LocalSpec<Row> = {
  search: label,
  sort: { type: label, email: (row) => Number(row.email?.Enabled ?? false), inApp: (row) => Number(row.inApp?.Enabled ?? false), audience },
  match: { email: (row, cond) => matchChoice(state(row.email), cond), inApp: (row, cond) => matchChoice(state(row.inApp), cond) },
}

/** What a new event sends to its organisers until the event itself chooses otherwise. */
export function SignalDefaultsSection() {
  const t = useT()
  const canWrite = useRole().can("notifications.settings.write")
  const saves = useRowSaves<Row>(rowKey, (_row, patch) => updateSignalDefault((patch.email ?? patch.inApp)!))
  const defs = useMemo<FilterDef[]>(() => CHANNELS.map(({ key, channel }) => ({ key, label: notifChannelLabel(channel), type: "choice", ops: ["in"], single: true, options: ["on", "off"].map((value) => ({ value, label: t(`admin.notif.settings.${value}`) })) })), [t])
  const list = useIndexList<Row>({
    table: "admin.notif.event-defaults", columns: COLUMNS, identity: "type", defs, defaultSort: { key: "type", dir: "asc" }, rowId: rowKey,
    fetch: async (query) => { await saves.settled(); const all = await read(); saves.remember(all, rowKey); return localPage(all, query, SPEC) },
  })
  const columns: ColumnDef<Row>[] = [
    { key: "type", label: t("admin.notif.settings.type"), sort: "type", width: 340, cell: label },
    ...CHANNELS.map(({ key, channel }): ColumnDef<Row> => ({ key, label: notifChannelLabel(channel), sort: key, firstDesc: true, width: COLUMNS.find((c) => c.key === key)!.width,
      cell: (row) => { const item = row[key]; return item && <Switch checked={item.Enabled} disabled={!canWrite} aria-label={`${label(row)} — ${notifChannelLabel(channel)}`} onCheckedChange={(v) => saves.change(list.patch, row, { [key]: { ...item, Enabled: v } })} /> } })),
    { key: "audience", label: t("admin.notif.signalDefaults.colAudience"), sort: "audience", width: 240, dim: true, cell: audience },
  ]
  return <IndexTable<Row> bare list={list} columns={columns} identity="type" title={t("admin.notif.signalDefaults.title")} rowId={rowKey} rowLabel={label} defs={defs}
    facets={async (def, others) => localFacets(await read(), def, others, SPEC)}
    searchLabel={t("admin.notif.settings.search")} emptyLabel={t("admin.table.nothingFound")} emptyInitialLabel={t("admin.notif.settings.empty")} errorLabel={t("admin.notif.loadError")} actionsLabel={t("admin.notif.logs.actions")} />
}
