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
import type { FilterDef } from "@/components/table/filters"
import { IndexTable } from "@/components/table/IndexTable"
import { localFacets, localPage, matchChoice, type LocalSpec } from "@/components/table/localList"
import { useIndexList, type ColumnDef } from "@/components/table/useIndexList"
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

const COLUMNS = [{ key: "name", width: 360 }, { key: "kind", width: 150 }, { key: "status", width: 240 }, { key: "updated", width: 180 }, { key: "updatedBy", width: 220 }]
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
    { key: "name", label: t("admin.notif.customTpl.col.template"), sort: "name", width: 360, cell: (row) => row.href ? <Link href={row.href} data-overflow-tip={row.name} className="block truncate font-medium text-foreground hover:underline">{row.name}</Link> : row.name },
    { key: "kind", label: t("admin.notif.customTpl.col.kind"), sort: "kind", width: 150, cell: (row) => <Badge size="sm" tone={row.kind === "custom" ? "ok" : undefined}>{t(`admin.notif.customTpl.kind.${row.kind}`)}</Badge> },
    { key: "status", label: t("admin.notif.list.colStatus"), sort: "status", width: 240, cell: (row) => <span className="flex flex-wrap items-center gap-2">
      {row.status === "manual" || row.status === "none" ? <span className="text-sm text-muted-foreground">{statusLabel(row.status)}</span> : <StatusPill status={row.status} label={statusLabel(row.status)} />}
      {row.draftPending && <Badge tone="warn" size="sm">{t("admin.notif.list.draftPending")}</Badge>}
    </span> },
    { key: "updated", label: t("admin.notif.list.colUpdated"), sort: "updated", firstDesc: true, dim: true, width: 180, cell: (row) => (row.updatedAt ? formatListDateTime(row.updatedAt) : "—") },
    { key: "updatedBy", label: t("admin.notif.list.colUpdatedBy"), sort: "updatedBy", width: 220, cell: (row) => !row.editor ? "—" : row.editor.id ? <Link href={`/users/detail?id=${row.editor.id}`} className="hover:underline">{row.editor.name}</Link> : row.editor.name },
  ]
  const create = canCustom ? { href: customTemplateHref(channel), label: t("admin.notif.customTpl.create") } : canWrite ? { href: pathOf(channel), label: t(`${texts}.new`) } : null
  return <div className="ib-index">
    <PageHeader title={t("admin.nav.notif.templates")} onTitleLine="always" actions={create && <Button asChild><Link href={create.href}><Plus aria-hidden className="mr-1.5 h-4 w-4" />{create.label}</Link></Button>} />
    <TemplateChannelTabs />
    <IndexTable<Row> bare list={list} columns={columns} identity="name" title={t(`${texts}.title`)} rowId={(row) => row.id} rowLabel={nameOf} defs={defs}
      facets={async (def, others) => localFacets(await load(), def, others, SPEC)}
      searchLabel={t("admin.notif.list.search")} emptyLabel={t("admin.table.nothingFound")} emptyInitialLabel={t(canCustom || canWrite ? `${texts}.empty` : `${texts}.emptyReadonly`)} errorLabel={t(`${texts}.loadError`)} actionsLabel={t("admin.notif.logs.actions")} />
  </div>
}

/** The message templates of one channel: what the platform sends by itself and what is saved for broadcasts. */
export function TemplatesPage({ channel }: { channel: TemplateChannel }) {
  const t = useT()
  return <RequirePermission perm="notifications.templates.read" fallback={<NoAccess />}>
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Templates channel={channel} /></Suspense>
  </RequirePermission>
}
