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
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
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
import { Input } from "@/components/ui/input"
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

  // ── Loading state ─────────────────────────────────────────────────────────
  if ((!entries && !loadError) || custom.loading) {
    return (
      <LoadingArea className="frost-panel frost-in h-full rounded-lg" label={t("admin.loading")} />
    )
  }

  // ── Error state ───────────────────────────────────────────────────────────
  if (loadError || custom.error) {
    return (
      <LoadError message={t("admin.notif.inapp.list.loadError")} error={(loadError ?? custom.error)?.cause} onRetry={() => { if (loadError) { setLoadError(null); setAttempt((key) => key + 1) } if (custom.error) custom.retry() }} className="frost-panel frost-in h-full rounded-lg" />
    )
  }

  const needle = search.trim().toLocaleLowerCase()
  const customShown = kind === "triggered" ? [] : custom.rows.filter((row) => row.Name.toLocaleLowerCase().includes(needle))
  const list = kind === "custom" ? [] : [...(entries ?? [])].filter((entry) => notifTypeLabel(entry.NotificationType).toLocaleLowerCase().includes(search.toLocaleLowerCase()) || entry.NotificationType.toLowerCase().includes(search.toLowerCase())).sort(compareEntries(sort, (id) => (id ? userNames[id]?.name ?? "" : "")))

  return (
    <div className="frost-in space-y-4">
      <PageHeader
        title={t("admin.notif.inapp.list.title")}
        actions={canCustom ? <CreateCustomTemplateButton channel="in_app" /> : canWrite && <Button asChild><Link href="/notifications/templates/in-app/detail"><Plus aria-hidden className="h-4 w-4" />{t("admin.notif.inapp.list.new")}</Link></Button>}
        filters={<div className="flex flex-wrap items-center gap-2"><Input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
          aria-label={t("admin.notif.list.search")} placeholder={t("admin.notif.list.search")} className="max-w-sm" />{canCustom && <TemplateKindSelect value={kind} onChange={setKind} />}</div>}
      />

      <TemplateChannelTabs />

      {/* Empty state */}
      {list.length === 0 && customShown.length === 0 ? (
        <div className="rounded-lg border border-border bg-background"><EmptyState picture="list" message={t(canCustom || canWrite ? "admin.notif.inapp.list.empty" : "admin.notif.inapp.list.emptyReadonly")} /></div>
      ) : (
        /* Grouped version table */
        <div role="region" tabIndex={0} aria-label={t("admin.notif.inapp.list.title")} className="max-w-full overflow-auto rounded-lg border border-border bg-background">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs font-medium text-muted-foreground">
                <SortableHeading label={canCustom ? t("admin.notif.customTpl.col.template") : t("admin.notif.list.colType")} field="type" sort={sort} onSort={(field) => setSort(nextSort(sort, field))} />
                {canCustom && <th className="px-4 py-2.5 text-left">{t("admin.notif.customTpl.col.kind")}</th>}
                <SortableHeading label={t("admin.notif.list.colStatus")} field="status" sort={sort} onSort={(field) => setSort(nextSort(sort, field))} />
                <SortableHeading label={t("admin.notif.list.colUpdated")} field="updated" sort={sort} onSort={(field) => setSort(nextSort(sort, field))} />
                <SortableHeading label={t("admin.notif.list.colUpdatedBy")} field="updatedBy" sort={sort} onSort={(field) => setSort(nextSort(sort, field))} />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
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
                    className="hover:bg-[var(--ib-hover)] transition-colors"
                  >
                    {/* Type */}
                    <td className="px-4 py-3">
                      {version || canWrite ? <Link
                        href={rowHref}
                        className="font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {notifTypeLabel(entry.NotificationType)}
                      </Link> : <span className="font-medium text-foreground">{notifTypeLabel(entry.NotificationType)}</span>}
                    </td>
                    {canCustom && <TriggeredKindCell />}

                    {/* Status */}
                    <td className="px-4 py-3">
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
                    <td className="px-4 py-3 text-muted-foreground">
                      {updatedAt}
                    </td>

                    {/* Updated by */}
                    <td className="px-4 py-3">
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
            </tbody>
          </table>
        </div>
      )}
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
          <LoadingArea className="frost-panel frost-in h-full rounded-lg" label={t("admin.loading")} />
        }
      >
        <InAppTemplateList />
      </Suspense>
    </RequirePermission>
  )
}
