"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { useT } from "@host/i18n/useT"
import { Button } from "@host/components/ui/button"
import { ConfirmDialog } from "@host/components/ui/confirm-dialog"
import { LoadingArea } from "@host/components/ui/spinner"
import { EmptyState } from "@host/components/ui/empty-state"
import { LoadError } from "@host/components/ui/load-error"
import { getLocale } from "@host/lib/language"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@ui/controls/dialog"
import { VersionDiffDialog } from "./VersionDiffDialog"
import type { DiffLine } from "./templateDiff"

export type TemplateVersion = {
  ID: string
  Status: "draft" | "published" | "unpublished"
  UpdatedAt: string
  PublishedAt: string | null
  /** The subject or title of the version. */
  Heading: string
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Null while the versions load. */
  versions: TemplateVersion[] | null
  loadError?: { cause: unknown } | null
  onRetry?: () => void
  currentId: string
  hrefFor: (id: string) => string
  canWrite: boolean
  /** Unsaved edits of the current version: restoring warns about them. */
  dirty: boolean
  busy: boolean
  onRestore: (id: string) => Promise<boolean>
  diff: (versionId: string) => Promise<DiffLine[]>
  status: (status: TemplateVersion["Status"]) => ReactNode
  /** How the panel writes a moment; the browser's own where it has no rule. */
  date?: (iso: string) => string
}

/** The versions of one template: open, compare with the current one, restore as a draft. */
export function VersionsDialog({ open, onOpenChange, versions, loadError, onRetry, currentId, hrefFor, canWrite, dirty, busy, onRestore, diff, status, date }: Props) {
  const t = useT()
  const [restoreSource, setRestoreSource] = useState<TemplateVersion | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState(false)
  const [diffId, setDiffId] = useState<string | null>(null)

  async function restore() {
    if (!restoreSource || restoring || busy) return
    setRestoring(true)
    setRestoreError(false)
    try {
      if (await onRestore(restoreSource.ID)) {
        setRestoreSource(null)
        onOpenChange(false)
      } else {
        setRestoreError(true)
      }
    } finally {
      setRestoring(false)
    }
  }

  return <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="max-w-2xl">
        <DialogHeader><DialogTitle>{t("ui.tpl.versions.title")}</DialogTitle></DialogHeader>
        <div className="min-h-40">
          {loadError && <LoadError message={t("ui.tpl.versions.loadError")} error={loadError.cause} compact onRetry={onRetry} />}
          {!loadError && versions === null && <LoadingArea compact label={t("ui.tpl.versions.loading")} />}
          {!loadError && versions?.length === 0 && <EmptyState picture="doc" message={t("ui.tpl.versions.empty")} />}
          {!loadError && versions?.map((version) => <div key={version.ID} className="flex flex-wrap items-center gap-3 border-b border-(--ib-line) py-2.5 last:border-b-0">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {status(version.Status)}
                <time className="text-xs text-(--ib-dim)" dateTime={version.PublishedAt ?? version.UpdatedAt}>{(date ?? ((iso: string) => new Date(iso).toLocaleString(getLocale())))(version.PublishedAt ?? version.UpdatedAt)}</time>
              </div>
              <p className="mt-1 truncate text-sm text-(--ib-ink)">{version.Heading}</p>
            </div>
            {version.ID === currentId
              ? <span className="text-xs font-medium text-(--ib-dim)">{t("ui.tpl.versions.current")}</span>
              : <Link href={hrefFor(version.ID)} onClick={() => onOpenChange(false)} className="text-xs font-medium text-(--ib-action) hover:underline">{t("ui.tpl.versions.open")}</Link>}
            {version.ID !== currentId && <Button type="button" variant="outline" onClick={() => setDiffId(version.ID)}>{t("ui.tpl.versions.compare")}</Button>}
            {canWrite && version.Status !== "draft" && <Button type="button" variant="outline" disabled={busy || restoring}
              onClick={() => { setRestoreError(false); setRestoreSource(version) }}>
              {t("ui.tpl.versions.restore")}
            </Button>}
          </div>)}
        </div>
      </DialogContent>
    </Dialog>

    <VersionDiffDialog versionId={diffId} load={diff} onClose={() => setDiffId(null)} />

    <ConfirmDialog open={restoreSource !== null} onCancel={() => { if (!restoring) setRestoreSource(null) }}
      busy={restoring} busyLabel={t("ui.tpl.versions.restoring")} disabled={busy} error={restoreError ? t("ui.tpl.versions.restoreError") : undefined}
      title={t("ui.tpl.versions.restoreTitle")}
      description={t(versions?.some((version) => version.Status === "draft") ? "ui.tpl.versions.restoreBody" : "ui.tpl.versions.restoreBodyNoDraft")}
      confirmLabel={t("ui.tpl.versions.restore")} onConfirm={() => void restore()}>
      {dirty && <p className="text-sm text-(--ib-danger)">{t("ui.tpl.versions.unsaved")}</p>}
    </ConfirmDialog>
  </>
}
