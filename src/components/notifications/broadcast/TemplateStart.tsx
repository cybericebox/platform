"use client"
import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import { SelectMenu } from "@/components/ui/select-menu"
import { LoadError } from "@/components/ui/load-error"
import { Spinner } from "@/components/ui/spinner"
import { listBroadcastTemplates } from "@/api/notifications/broadcastTemplates"
import { loadBroadcastTemplates, savedBroadcastTemplates, type BroadcastTemplate } from "./broadcastTemplates"

// "Start from a template": the saved broadcast templates first, then the published notification templates. Picking one
// hands it to the composer, which prefills itself from it; the template itself does not change.
export function TemplateStart({ onPick }: { onPick: (template: BroadcastTemplate) => void }) {
  const t = useT()
  const [templates, setTemplates] = useState<(BroadcastTemplate & { group: string })[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([listBroadcastTemplates(), loadBroadcastTemplates()]).then(
      ([saved, signals]) => {
        if (cancelled) return
        setTemplates([
          ...savedBroadcastTemplates(saved).map((template) => ({ ...template, group: t("admin.notif.broadcast.template.groupSaved") })),
          ...signals.map((template) => ({ ...template, group: t("admin.notif.broadcast.template.groupSignals") })),
        ])
        setError(null)
      },
      (cause) => { if (!cancelled) setError({ cause }) },
    )
    return () => { cancelled = true }
  }, [attempt, t])

  if (error) return <LoadError compact message={t("admin.notif.broadcast.template.loadError")} onRetry={() => { setError(null); setAttempt((n) => n + 1) }} className="rounded-md border border-border" />
  if (!templates) return <div className="flex h-10 items-center justify-center"><Spinner size="sm" /></div>
  const options = templates.map((template) => ({
    value: template.type,
    label: template.label,
    group: template.group,
    description: [template.email && t("admin.notif.broadcast.channel.email"), template.inApp && t("admin.notif.broadcast.channel.in_app")].filter(Boolean).join(" · "),
  }))
  return (
    <div className="max-w-sm">
      <label className="mb-1 block text-sm font-medium text-foreground">{t("admin.notif.broadcast.template.start")}</label>
      <SelectMenu value="" onChange={(type) => { const found = templates.find((template) => template.type === type); if (found) onPick(found) }} options={options} disabled={options.length === 0} placeholder={t(options.length === 0 ? "admin.notif.broadcast.template.none" : "admin.notif.broadcast.template.placeholder")} ariaLabel={t("admin.notif.broadcast.template.start")} className="w-full" />
      <p className="mt-1 text-xs text-muted-foreground">{t("admin.notif.broadcast.template.help")}</p>
    </div>
  )
}
