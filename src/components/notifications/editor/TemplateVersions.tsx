"use client"

import { useT } from "@/i18n/useT"
import { getLocale } from "@/lib/language"
import { useEffect, useState } from "react"
import Link from "next/link"
import { ChevronDown } from "lucide-react"
import { listEmailTemplates } from "@/api/notifications/emailTemplates"
import { listInAppTemplates } from "@/api/notifications/inAppTemplates"
import { statusLabelKey } from "@/lib/templateStatus"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { StatusPill } from "@/components/notifications/StatusPill"
import { LoadingArea } from "@/components/ui/spinner"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { VersionDiffDialog } from "./VersionDiffDialog"

type Version = {
  ID: string
  Status: "draft" | "published" | "unpublished"
  UpdatedAt: string
  PublishedAt: string | null
  Title?: string
  Subject?: string
}

type Props = {
  channel: "in-app" | "email"
  notificationType: string
  currentId: string
  canWrite: boolean
  dirty: boolean
  busy: boolean
  refreshKey: number
  onRestore: (sourceId: string) => Promise<boolean>
}

export function TemplateVersions({ channel, notificationType, currentId, canWrite, dirty, busy, refreshKey, onRestore }: Props) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [versions, setVersions] = useState<Version[] | null>(null)
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [restoreSource, setRestoreSource] = useState<Version | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState(false)
  const [diffId, setDiffId] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !notificationType) return
    let active = true
    const request = channel === "email"
      ? listEmailTemplates({ type: notificationType })
      : listInAppTemplates({ type: notificationType })
    request.then((result) => {
      if (!active) return
      setVersions(result.Templates
        .filter((version) => version.NotificationType === notificationType)
        .sort((a, b) => Date.parse(b.PublishedAt ?? b.UpdatedAt) - Date.parse(a.PublishedAt ?? a.UpdatedAt)))
      setLoadError(null)
    }).catch((cause) => { if (active) setLoadError({ cause }) })
    return () => { active = false }
  }, [channel, notificationType, open, refreshKey, attempt])

  async function restore() {
    if (!restoreSource || restoring || busy) return
    setRestoring(true)
    setRestoreError(false)
    try {
      if (await onRestore(restoreSource.ID)) {
        setRestoreSource(null)
        setOpen(false)
      } else {
        setRestoreError(true)
      }
    } finally {
      setRestoring(false)
    }
  }

  return <>
    <section className="mb-6 rounded-lg border border-border bg-card">
      <button type="button" aria-expanded={open} onClick={() => {
        if (!open) { setVersions(null); setLoadError(null) }
        setOpen(!open)
      }} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-foreground hover:bg-accent/50">
        {t("admin.notif.versions.title")}
        <ChevronDown aria-hidden="true" className={`h-4 w-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="border-t border-border px-4 py-2">
        {loadError && <LoadError message={t("admin.notif.versions.loadError")} error={loadError.cause} compact onRetry={() => { setLoadError(null); setVersions(null); setAttempt((key) => key + 1) }} />}
        {!loadError && versions === null && <LoadingArea compact label={t("admin.loading")} />}
        {!loadError && versions?.length === 0 && <EmptyState message={t("admin.notif.versions.empty")} compact />}
        {!loadError && versions?.map((version) => <div key={version.ID} className="flex flex-wrap items-center gap-3 border-b border-border py-2.5 last:border-b-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={version.Status} label={t(statusLabelKey(version.Status))} />
              <span className="text-xs text-muted-foreground">{new Date(version.PublishedAt ?? version.UpdatedAt).toLocaleString(getLocale())}</span>
            </div>
            <p className="mt-1 truncate text-sm text-foreground">{channel === "email" ? version.Subject : version.Title}</p>
          </div>
          {version.ID === currentId
            ? <span className="text-xs font-medium text-muted-foreground">{t("admin.notif.versions.current")}</span>
            : <Link href={`/notifications/templates/${channel}/detail?id=${version.ID}`} className="text-xs font-medium text-primary hover:underline">{t("admin.notif.versions.open")}</Link>}
          {version.ID !== currentId && <Button type="button" size="sm" variant="outline" onClick={() => setDiffId(version.ID)}>{t("admin.notif.diff.action")}</Button>}
          {canWrite && version.Status !== "draft" && <Button type="button" size="sm" variant="outline" disabled={busy || restoring}
            onClick={() => { setRestoreError(false); setRestoreSource(version) }}>
            {t("admin.notif.tpl.rollback")}
          </Button>}
        </div>)}
      </div>}
    </section>

    <VersionDiffDialog channel={channel} versionId={diffId} currentId={currentId} onClose={() => setDiffId(null)} />

    <ConfirmDialog open={restoreSource !== null} onCancel={() => { if (!restoring) setRestoreSource(null) }}
      busy={restoring} busyLabel={t("busy.restoring")} disabled={busy} error={restoreError ? t("admin.notif.versions.restoreError") : null}
      title={t("admin.notif.versions.restoreTitle")}
      description={t(versions?.some((version) => version.Status === "draft")
        ? "admin.notif.versions.restoreDescription"
        : "admin.notif.versions.restoreDescriptionNoDraft")}
      cancelLabel={t("admin.notif.tpl.cancel")} confirmLabel={t("admin.notif.tpl.rollback")}
      onConfirm={() => void restore()}>
      {dirty && <p className="text-sm text-destructive">{t("admin.notif.versions.unsavedWarning")}</p>}
    </ConfirmDialog>
  </>
}
