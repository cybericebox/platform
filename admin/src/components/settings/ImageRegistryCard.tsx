"use client"
import { useState, type ReactNode } from "react"
import { checkImageRegistryNow, type ImageRegistrySettings, type RegistryCheck } from "@/api/imageRegistry/settings"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { useT } from "@/i18n/useT"
import { formatListDateTime } from "@/lib/locale"
import { FormCard } from "@ui/page/FormPage"

const KNOWN_REASONS = ["unauthorized", "not_found", "invalid_key", "password_too_long"]
const KNOWN_FAILURES = ["unreachable", "rate_limited"]
const known = (list: string[], code: string) => (list.includes(code) ? code : "other")

/** Whether the key works and when it was checked. */
function checkText(check: RegistryCheck): string {
  if (check.State === "") return t("admin.imageRegistry.check.never")
  const date = formatListDateTime(check.CheckedAt)
  if (check.State === "ok") return t("admin.imageRegistry.check.ok", { date })
  return t("admin.imageRegistry.check.broken", { date, reason: t(`admin.imageRegistry.check.reason.${known(KNOWN_REASONS, check.Reason)}`) })
}

/** The last result of one key. A broken one reads as an error, never by colour alone (the text says it); an attempt that gave no verdict is told under it. */
function CheckResult({ check }: { check: RegistryCheck }) {
  useT()
  return <>
    <span className={check.State === "broken" ? "text-destructive" : undefined}>{checkText(check)}</span>
    {check.Failure && <span className="block text-muted-foreground">
      {t("admin.imageRegistry.check.retry", { date: formatListDateTime(check.AttemptedAt), reason: t(`admin.imageRegistry.check.failure.${known(KNOWN_FAILURES, check.Failure)}`) })}
    </span>}
  </>
}

/**
 * The platform image registry as the server is set to use it: where the images are and whether the keys work. Nothing is
 * changed here, and no key is ever shown; the only action is to check the keys now.
 */
export function ImageRegistryCard({ settings, canWrite, onChange }: {
  settings: ImageRegistrySettings
  canWrite: boolean
  onChange: (next: ImageRegistrySettings) => void
}) {
  const t = useT()
  const [busy, setBusy] = useState(false)

  async function checkNow() {
    if (busy) return
    setBusy(true)
    try {
      onChange(await checkImageRegistryNow())
      toast.success(t("admin.imageRegistry.check.done"))
    } catch (err) {
      toast.error(localizedError(err))
    } finally {
      setBusy(false)
    }
  }

  if (!settings.Configured) return (
    <FormCard title={t("admin.imageRegistry.title")}>
      <p className="m-0 text-sm text-muted-foreground">{t("admin.imageRegistry.notSet")}</p>
    </FormCard>
  )
  const facts: [string, ReactNode][] = [
    ["provider", settings.Provider && t(`admin.imageRegistry.provider.${settings.Provider}`)],
    ["repository", settings.Repository],
    ["pushKey", <CheckResult key="push" check={settings.PushCheck} />],
    ["pullKey", settings.PullKeySet ? <CheckResult key="pull" check={settings.PullCheck} /> : t("admin.imageRegistry.pullKey.none")],
  ]
  return (
    <FormCard title={t("admin.imageRegistry.title")} help={t("admin.imageRegistry.help")} actions={canWrite &&
      <Button type="button" variant="outline" busy={busy} busyLabel={t("busy.checking")} onClick={() => void checkNow()}>{t("admin.imageRegistry.check.now")}</Button>}>
      <dl className="m-0 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
        {facts.map(([key, value]) => <div key={key} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{t(`admin.imageRegistry.${key}`)}</dt>
          <dd className="m-0 mt-0.5 break-words text-foreground">{value}</dd>
        </div>)}
      </dl>
    </FormCard>
  )
}
