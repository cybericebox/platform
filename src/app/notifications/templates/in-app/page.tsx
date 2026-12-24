"use client"

/**
 * In-app templates grouped list page (SP5 Task 4).
 *
 * Route: /notifications/templates/in-app
 *
 * Fetches `latestInAppTemplates()` on mount and renders one row per
 * notification type showing the effective version status, a draft-pending
 * badge when a draft exists alongside a published version, the last editor's
 * name, and a link to the detail editor.
 *
 * pickVersion precedence: Draft > Published > Unpublished — the row link
 * always targets the most editable / interesting version.
 */

import { useT } from "@/i18n/useT"
import { useCachedState } from "@/lib/pageCache"
import { Suspense, useEffect, useState } from "react"
import Link from "next/link"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { NoAccess } from "@/components/rbac/NoAccess"
import { TableState, TableWrap, Th } from "@/components/common/DsTable"
import { StatusPill } from "@/components/notifications/StatusPill"
import {
  latestInAppTemplates,
  type InAppLatestEntry,
  type InAppTemplate,
} from "@/api/notifications/inAppTemplates"
import {
  effectiveStatus,
  hasDraftPending,
  statusLabelKey,
} from "@/lib/templateStatus"
import { useUserNames } from "@/lib/userNames"
import { notifTypeLabel } from "@/utils/notifType"
import { useRole } from "@/lib/useRole"
import { LoadingArea } from "@/components/ui/spinner"
import { PageHeader } from "@/components/ui/page-header"
import { TemplateChannelTabs } from "@/components/notifications/templates/TemplateChannelTabs"
import { SortableHeading, compareEntries, nextSort, type TemplateSort } from "@/components/notifications/templates/templateSort"
import { Button } from "@/components/ui/button"
import { SearchInput } from "@/components/ui/search-input"
import { Badge } from "@/components/ui/badge"
import { formatDateTime } from "@/lib/locale"
import { Plus } from "lucide-react"
import { CreateCustomTemplateButton, CustomTemplateRow, TemplateKindSelect, TriggeredKindCell, useCustomTemplates, type TemplateKindFilter } from "@/components/notifications/templates/customTemplates"

// ── Helper: pick the most relevant version for row link ──────────────────────

function pickVersion(entry: InAppLatestEntry): InAppTemplate | null {
  return entry.Draft ?? entry.Published ?? entry.Unpublished
}

// ── Helper: pick the most relevant UpdatedByUserID (fallback across versions) ─

function pickUpdatedBy(entry: InAppLatestEntry): string | null {
  // Prefer effective version's UpdatedByUserID
  const status = effectiveStatus(entry)
  const effectiveVersion =
    status === "published"
      ? entry.Published
      : status === "draft"
        ? entry.Draft
        : entry.Unpublished

  if (effectiveVersion?.UpdatedByUserID) {
    return effectiveVersion.UpdatedByUserID
  }

  // Fallback to first non-null UpdatedByUserID among Draft, Published, Unpublished
  if (entry.Draft?.UpdatedByUserID) return entry.Draft.UpdatedByUserID
  if (entry.Published?.UpdatedByUserID) return entry.Published.UpdatedByUserID
  if (entry.Unpublished?.UpdatedByUserID) return entry.Unpublished.UpdatedByUserID

  return null
}

// ── Inner component (needs Suspense wrapper for static export) ────────────────

function InAppTemplateList() {
  const t = useT()
  const role = useRole()
  const canWrite = role.can("notifications.templates.write")
  // Custom templates (saved broadcast messages) are managed by whoever may send broadcasts.
  const canCustom = role.can("notifications.broadcast")
  const custom = useCustomTemplates("in_app", canCustom)
  const [kind, setKind] = useState<TemplateKindFilter>("all")
  const [sort, setSort] = useState<TemplateSort>({ key: "type", dir: "asc" })
  const [entries, setEntries] = useCachedState<InAppLatestEntry[] | null>("templates:in-app", null)
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState("")

  useEffect(() => {
    latestInAppTemplates()
      .then(setEntries)
      .catch((cause) => setLoadError({ cause }))
  }, [attempt, setEntries])

  // Collect all UpdatedByUserID values using fallback logic
  const userIds: (string | null | undefined)[] = (entries ?? []).map((entry) => {
    return pickUpdatedBy(entry)
  })

  const userNames = useUserNames(userIds)

  const loading = (!entries && !loadError) || custom.loading
  const failure = loadError ?? custom.error
  const retry = () => { if (loadError) { setLoadError(null); setAttempt((key) => key + 1) } if (custom.error) custom.retry() }

  const needle = search.trim().toLocaleLowerCase()
  const customShown = kind === "triggered" ? [] : custom.rows.filter((row) => row.Name.toLocaleLowerCase().includes(needle))
  const list = kind === "custom" ? [] : [...(entries ?? [])].filter((entry) => notifTypeLabel(entry.NotificationType).toLocaleLowerCase().includes(search.toLocaleLowerCase()) || entry.NotificationType.toLowerCase().includes(search.toLowerCase())).sort(compareEntries(sort, (id) => (id ? userNames[id]?.name ?? "" : "")))

  const total = list.length + customShown.length
  const narrowed = needle !== "" || kind !== "all"
  const state = failure ? "error" : loading ? "loading" : total === 0 ? "empty" : null
  const title = t("admin.notif.inapp.list.title")

  return (
    <div className="ib-index">
      <PageHeader title={t("admin.nav.notif.templates")}
        actions={canCustom ? <CreateCustomTemplateButton channel="in_app" /> : canWrite && <Button asChild><Link href="/notifications/templates/in-app/detail"><Plus aria-hidden className="h-4 w-4" />{t("admin.notif.inapp.list.new")}</Link></Button>} />
      <TemplateChannelTabs />
      <TableWrap fill label={title} rows={10} className="min-h-0"
        toolbar={<><SearchInput value={search} onChange={setSearch} label={t("admin.notif.list.search")} />{canCustom && <TemplateKindSelect value={kind} onChange={setKind} />}</>}
        footer={<span className="text-sm text-muted-foreground">{t("admin.table.totalCount", { total })}</span>}>
          <table className="ib-table" aria-label={title}>
            <thead>
              <tr>
                <SortableHeading label={canCustom ? t("admin.notif.customTpl.col.template") : t("admin.notif.list.colType")} field="type" sort={sort} onSort={(field) => setSort(nextSort(sort, field))} />
                {canCustom && <Th>{t("admin.notif.customTpl.col.kind")}</Th>}
                <SortableHeading label={t("admin.notif.list.colStatus")} field="status" sort={sort} onSort={(field) => setSort(nextSort(sort, field))} />
                <SortableHeading label={t("admin.notif.list.colUpdated")} field="updated" sort={sort} onSort={(field) => setSort(nextSort(sort, field))} />
                <SortableHeading label={t("admin.notif.list.colUpdatedBy")} field="updatedBy" sort={sort} onSort={(field) => setSort(nextSort(sort, field))} />
              </tr>
            </thead>
            {state ? <TableState colSpan={canCustom ? 5 : 4} kind={state} error={failure?.cause} onRetry={retry} picture={narrowed ? "search" : "table"} onReset={narrowed ? () => { setSearch(""); setKind("all") } : undefined}
              message={t(state === "error" ? "admin.notif.inapp.list.loadError" : narrowed ? "admin.table.nothingFound" : canCustom || canWrite ? "admin.notif.inapp.list.empty" : "admin.notif.inapp.list.emptyReadonly")} /> :
            <tbody>
              {list.map((entry) => {
                const status = effectiveStatus(entry)
                const draftPending = hasDraftPending(entry)
                const version = pickVersion(entry)

                // Effective version for date/editor display
                const effectiveVersion =
                  status === "published"
                    ? entry.Published
                    : status === "draft"
                      ? entry.Draft
                      : entry.Unpublished

                const updatedAt = effectiveVersion?.UpdatedAt
                  ? formatDateTime(effectiveVersion.UpdatedAt, { dateStyle: "short", timeStyle: "short" })
                  : "—"

                const editorId = pickUpdatedBy(entry)
                const editor = editorId ? userNames[editorId] : null

                const rowHref = version
                  ? `/notifications/templates/in-app/detail?id=${version.ID}`
                  : `/notifications/templates/in-app/detail?type=${encodeURIComponent(entry.NotificationType)}`

                return (
                  <tr
                    key={entry.NotificationType}
                  >
                    {/* Type */}
                    <td>
                      {version || canWrite ? <Link
                        href={rowHref}
                        className="font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {notifTypeLabel(entry.NotificationType)}
                      </Link> : <span className="font-medium text-foreground">{notifTypeLabel(entry.NotificationType)}</span>}
                    </td>
                    {canCustom && <TriggeredKindCell />}

                    {/* Status */}
                    <td>
                      <div className="flex flex-wrap items-center gap-2">
                        {status ? (
                          <StatusPill
                            status={status}
                            label={t(statusLabelKey(status))}
                          />
                        ) : (
                          <span className="text-xs text-muted-foreground">{t("admin.notif.tpl.notConfigured")}</span>
                        )}
                        {draftPending && (
                          <Badge tone="warn" size="sm">{t("admin.notif.list.draftPending")}</Badge>
                        )}
                        {[entry.Draft, entry.Published, entry.Unpublished].filter((item): item is InAppTemplate => Boolean(item)).map((item) =>
                          <Link key={item.ID} href={`/notifications/templates/in-app/detail?id=${item.ID}`}
                            className="text-xs text-primary underline-offset-2 hover:underline">{t(`admin.notif.tpl.version.${item.Status}`)}</Link>,
                        )}
                      </div>
                    </td>

                    {/* Updated at */}
                    <td className="ib-table__dim">
                      {updatedAt}
                    </td>

                    {/* Updated by */}
                    <td>
                      {editor ? (
                        <Link
                          href={editor.href}
                          className="text-primary hover:underline"
                        >
                          {editor.name}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
              {customShown.map((template) => <CustomTemplateRow key={`custom:${template.ID}`} template={template} channel="in_app" />)}
            </tbody>}
          </table>
      </TableWrap>
    </div>
  )
}

// ── Page export ───────────────────────────────────────────────────────────────

export default function Page() {
  const t = useT()
  return (
    <RequirePermission
      perm="notifications.templates.read"
      fallback={<NoAccess />}
    >
      <Suspense
        fallback={
          <LoadingArea className="h-full" label={t("admin.loading")} />
        }
      >
        <InAppTemplateList />
      </Suspense>
    </RequirePermission>
  )
}
