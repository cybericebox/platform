"use client"

import { useT } from "@/i18n/useT"
import { getEmailTemplate } from "@/api/notifications/emailTemplates"
import { getInAppTemplate } from "@/api/notifications/inAppTemplates"
import { VersionDiffDialog as SharedDiffDialog } from "@ui/templates/versions/VersionDiffDialog"
import { emailLines, inAppLines, lineDiff } from "@ui/templates/versions/templateDiff"
import { diffLabels } from "@ui/templates/versions/diffLabels"

/** The shared comparison, reading both versions from the platform. */
export function VersionDiffDialog({ channel, versionId, currentId, onClose }: { channel: "email" | "in-app"; versionId: string | null; currentId: string; onClose: () => void }) {
  const t = useT()
  const load = (id: string) => channel === "email"
    ? Promise.all([getEmailTemplate(id), getEmailTemplate(currentId)]).then(([a, b]) => lineDiff(emailLines(a, diffLabels(t).email), emailLines(b, diffLabels(t).email)))
    : Promise.all([getInAppTemplate(id), getInAppTemplate(currentId)]).then(([a, b]) => lineDiff(inAppLines(a, diffLabels(t).inApp), inAppLines(b, diffLabels(t).inApp)))
  return <SharedDiffDialog versionId={versionId} load={load} onClose={onClose} />
}
