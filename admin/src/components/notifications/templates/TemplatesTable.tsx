"use client"
import { useT } from "@/i18n/useT"
import { t } from "@/i18n/t"
import { Suspense, useMemo } from "react"
import Link from "next/link"
import { Plus } from "lucide-react"
import { listBroadcastTemplates } from "@/api/notifications/broadcastTemplates"
import { latestEmailTemplates } from "@/api/notifications/emailTemplates"
import { latestInAppTemplates } from "@/api/notifications/inAppTemplates"
import { StatusPill } from "@/components/notifications/StatusPill"
import { NoAccess } from "@/components/rbac/NoAccess"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import type { FilterDef } from "@ui/table/filters"
import { IndexTable } from "@ui/table/IndexTable"
import { templateColumns } from "@ui/templates/list/columns"
import { localFacets, localPage, matchChoice, type LocalSpec } from "@ui/table/localList"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"
import { LoadingArea } from "@/components/ui/spinner"
import { formatListDateTime } from "@/lib/locale"
import { effectiveStatus, hasDraftPending, statusLabelKey } from "@/lib/templateStatus"
import { useRole } from "@/lib/useRole"
import { fetchUserName } from "@/lib/userNames"
import { notifTypeLabel } from "@/utils/notifType"
import { TemplateChannelTabs } from "./TemplateChannelTabs"
import { customTemplateHref, type TemplateChannel } from "./customTemplates"

type Version = { ID: string; UpdatedAt?: string | null; UpdatedByUserID?: string | null }
type Entry = { NotificationType: string; Draft: Version | null; Published: Version | null; Unpublished: Version | null }
type Row = {
  id: string
  name: string
  /** A platform action sends it, or it is a saved message for broadcasts. */
  kind: "triggered" | "custom"
  /** Null: nothing written yet. */
  href: string | null
  status: string
  draftPending: boolean
  updatedAt: string | null
  editor: { id: string | null; name: string } | null
}

const COLUMNS = [{ key: "name", width: 360 }, { key: "kind", width: 150 }, { key: "status", width: 240, floor: 220 }, { key: "updated", width: 180 }, { key: "updatedBy", width: 220 }]
const PLAIN_COLUMNS = COLUMNS.filter((column) => column.key !== "kind")
const STATUSES = ["published", "draft", "unpublished", "none"]
const statusLabel = (status: string) => (status === "manual" ? t("admin.notif.customTpl.manualOnly") : status === "none" ? t("admin.notif.tpl.notConfigured") : t(statusLabelKey(status)))
const nameOf = (row: Row) => row.name
const pathOf = (channel: TemplateChannel) => `/notifications/templates/${channel === "email" ? "email" : "in-app"}/detail`

async function triggeredRow(entry: Entry, channel: TemplateChannel, canWrite: boolean): Promise<Row> {
  const status = effectiveStatus(entry)
  const shown = status === "published" ? entry.Published : status === "draft" ? entry.Draft : entry.Unpublished
  // The version to work on: a draft beside the live one opens first.
  const open = entry.Draft ?? entry.Published ?? entry.Unpublished
  const editor = [shown, entry.Draft, entry.Published, entry.Unpublished].find((version) => version?.UpdatedByUserID)?.UpdatedByUserID
  return {
    id: entry.NotificationType, name: notifTypeLabel(entry.NotificationType), kind: "triggered",
    href: open ? `${pathOf(channel)}?id=${open.ID}` : canWrite ? `${pathOf(channel)}?type=${encodeURIComponent(entry.NotificationType)}` : null,
    status: status ?? "none", draftPending: hasDraftPending(entry), updatedAt: shown?.UpdatedAt ?? null,
    editor: editor ? { id: editor, name: (await fetchUserName(editor)).name } : null,
  }
}

async function read(channel: TemplateChannel, canWrite: boolean, withCustom: boolean): Promise<Row[]> {
  const [entries, custom] = await Promise.all([
    (channel === "email" ? latestEmailTemplates() : latestInAppTemplates()) as Promise<Entry[]>,
    withCustom ? listBroadcastTemplates() : Promise.resolve([]),
  ])
  return [
    ...await Promise.all((entries ?? []).map((entry) => triggeredRow(entry, channel, canWrite))),
    ...(custom ?? []).filter((template) => (template.Channels ?? []).includes(channel)).map((template): Row => ({
      id: `custom:${template.ID}`, name: template.Name, kind: "custom", href: customTemplateHref(channel, template.ID), status: "manual", draftPending: false,
      updatedAt: template.UpdatedAt, editor: template.UpdatedByName ? { id: template.UpdatedBy, name: template.UpdatedByName } : null,
    })),
  ]
}

const SPEC: LocalSpec<Row> = {
  search: nameOf,
  sort: { name: nameOf, kind: (row) => row.kind, status: (row) => statusLabel(row.status), updated: (row) => Date.parse(row.updatedAt ?? "") || 0, updatedBy: (row) => row.editor?.name ?? "" },
  match: {
    kind: (row, cond) => matchChoice([row.kind], cond),
    status: (row, cond) => matchChoice(row.draftPending ? [row.status, "draft"] : [row.status], cond),
  },
}

// The name takes the free room of this table; the kind gives way first.
const sizedColumns = (columns: ColumnDef<Row>[]) => columns.map((column) =>
  column.key === "name" ? { ...column, grow: 200 } : column.key === "kind" ? { ...column, drop: 1 } : column)

function Templates({ channel }: { channel: TemplateChannel }) {
  const t = useT()
  const role = useRole()
  const canWrite = role.can("notifications.templates.write")
  // Custom templates (saved broadcast messages) are managed by whoever may send broadcasts.
  const canCustom = role.can("notifications.broadcast")
  const texts = channel === "email" ? "admin.notif.list" : "admin.notif.inapp.list"
  const defs = useMemo<FilterDef[]>(() => [
    ...(canCustom ? [{ key: "kind", label: t("admin.notif.customTpl.col.kind"), type: "choice", ops: ["in"], options: ["triggered", "custom"].map((value) => ({ value, label: t(`admin.notif.customTpl.kind.${value}`) })) } satisfies FilterDef] : []),
    { key: "status", label: t("admin.notif.list.colStatus"), type: "choice", ops: ["in"], options: STATUSES.map((value) => ({ value, label: statusLabel(value) })) },
  ], [t, canCustom])
  const load = () => read(channel, canWrite, canCustom)
  const list = useIndexList<Row>({
    table: `admin.notif.templates-${channel === "email" ? "email" : "in-app"}`, columns: canCustom ? COLUMNS : PLAIN_COLUMNS, identity: "name", defs, defaultSort: { key: "name", dir: "asc" },
    rowId: (row) => row.id, fetch: async (query) => localPage(await load(), query, SPEC),
  })
  const columns: ColumnDef<Row>[] = [
    ...sizedColumns(templateColumns<Row>({
      labels: { template: t("admin.notif.customTpl.col.template"), kind: t("admin.notif.customTpl.col.kind"), status: t("admin.notif.list.colStatus"), updated: t("admin.notif.list.colUpdated") },
      kindLabel: (kind) => t(`admin.notif.customTpl.kind.${kind}`),
      date: formatListDateTime,
      status: (row) => <span className="inline-flex items-center gap-2 whitespace-nowrap">
        {row.status === "manual" || row.status === "none" ? <span className="text-sm text-muted-foreground">{statusLabel(row.status)}</span> : <StatusPill status={row.status} label={statusLabel(row.status)} />}
        {row.draftPending && <Badge tone="warn" size="sm">{t("admin.notif.list.draftPending")}</Badge>}
      </span>,
    })),
    { key: "updatedBy", label: t("admin.notif.list.colUpdatedBy"), sort: "updatedBy", width: 220, grow: 120, drop: 2, text: (row) => row.editor?.name ?? "", cell: (row) => !row.editor ? "—" : row.editor.id ? <Link href={`/users/detail?id=${row.editor.id}`} className="hover:underline">{row.editor.name}</Link> : row.editor.name },
  ]
  const create = canCustom ? { href: customTemplateHref(channel), label: t("admin.notif.customTpl.create") } : canWrite ? { href: pathOf(channel), label: t(`${texts}.new`) } : null
  return <div className="ib-index">
    <PageHeader title={t("ui.notif.menu.templates")} onTitleLine="always" actions={create && <Button asChild><Link href={create.href}><Plus aria-hidden className="h-4 w-4" />{create.label}</Link></Button>} />
    <TemplateChannelTabs />
    <IndexTable<Row> bare list={list} columns={columns} identity="name" title={t(`${texts}.title`)} rowId={(row) => row.id} rowLabel={nameOf} defs={defs}
      facets={async (def, others) => localFacets(await load(), def, others, SPEC)}
      searchLabel={t("admin.notif.list.search")} emptyLabel={t("admin.notif.list.notFound")} emptyInitialLabel={t(canCustom || canWrite ? `${texts}.empty` : `${texts}.emptyReadonly`)} errorLabel={t(`${texts}.loadError`)} actionsLabel={t("admin.notif.logs.actions")}
      emptyAction={create && <Button asChild><Link href={create.href}><Plus aria-hidden className="h-4 w-4" />{create.label}</Link></Button>} />
  </div>
}

/** The message templates of one channel: what the platform sends by itself and what is saved for broadcasts. */
export function TemplatesPage({ channel }: { channel: TemplateChannel }) {
  const t = useT()
  return <RequirePermission perm="notifications.templates.read" fallback={<NoAccess />}>
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Templates channel={channel} /></Suspense>
  </RequirePermission>
}
