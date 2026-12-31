"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import { getEmailTemplate, listEmailTemplates } from "@/api/notifications/emailTemplates"
import { getInAppTemplate, listInAppTemplates } from "@/api/notifications/inAppTemplates"
import { statusLabelKey } from "@/lib/templateStatus"
import { formatDateTime } from "@/lib/locale"
import { StatusPill } from "@/components/notifications/StatusPill"
import { VersionsDialog } from "@ui/templates/versions/VersionsDialog"
import { emailLines, inAppLines, lineDiff } from "@ui/templates/versions/templateDiff"
import { diffLabels } from "@ui/templates/versions/diffLabels"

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
  open: boolean
  onOpenChange: (open: boolean) => void
  onRestore: (sourceId: string) => Promise<boolean>
}

export function TemplateVersions({ channel, notificationType, currentId, canWrite, dirty, busy, refreshKey, open, onOpenChange, onRestore }: Props) {
  const t = useT()
  const [versions, setVersions] = useState<Version[] | null>(null)
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  const [attempt, setAttempt] = useState(0)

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

  const diff = (id: string) => channel === "email"
    ? Promise.all([getEmailTemplate(id), getEmailTemplate(currentId)]).then(([a, b]) => lineDiff(emailLines(a, diffLabels(t).email), emailLines(b, diffLabels(t).email)))
    : Promise.all([getInAppTemplate(id), getInAppTemplate(currentId)]).then(([a, b]) => lineDiff(inAppLines(a, diffLabels(t).inApp), inAppLines(b, diffLabels(t).inApp)))

  return <VersionsDialog open={open} onOpenChange={onOpenChange} currentId={currentId} canWrite={canWrite} dirty={dirty} busy={busy} onRestore={onRestore} diff={diff} date={formatDateTime}
    versions={versions && versions.map((version) => ({ ...version, Heading: (channel === "email" ? version.Subject : version.Title) ?? "" }))}
    loadError={loadError} onRetry={() => { setLoadError(null); setVersions(null); setAttempt((key) => key + 1) }}
    hrefFor={(id) => `/notifications/templates/${channel}/detail?id=${id}`}
    status={(status) => <StatusPill status={status} label={t(statusLabelKey(status))} />} />
}
