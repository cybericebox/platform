"use client"

import { useId } from "react"
import { useT } from "@host/i18n/useT"
import { Checkbox } from "@host/components/ui/checkbox"
import { FieldLabel } from "@host/components/ui/field-label"

type Channels = { email: boolean; inApp: boolean }

/** Where a message goes; at least one channel. */
export function ChannelsField({ value, onChange, error }: { value: Channels; onChange: (patch: Partial<Channels>) => void; error?: string }) {
  const t = useT()
  const id = useId()
  return <section className="space-y-1" role="group" aria-label={t("ui.notif.broadcast.channels")} aria-describedby={error ? `${id}-error` : undefined}>
    <FieldLabel required help={t("ui.tpl.message.channelsHelp")}>{t("ui.notif.broadcast.channels")}</FieldLabel>
    <div className="flex flex-wrap gap-x-6 gap-y-2">
      <Checkbox checked={value.email} aria-invalid={!!error || undefined} onChange={(event) => onChange({ email: event.target.checked })} label={t("ui.notif.broadcast.channel.email")} />
      <Checkbox checked={value.inApp} aria-invalid={!!error || undefined} onChange={(event) => onChange({ inApp: event.target.checked })} label={t("ui.notif.broadcast.channel.in_app")} />
    </div>
    {error && <p id={`${id}-error`} role="alert" className="text-xs text-(--ib-danger)">{error}</p>}
  </section>
}
