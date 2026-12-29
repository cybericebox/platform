"use client"

import { useT } from "@host/i18n/useT"
import { useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { NotificationIcon } from "@host/components/ui/notification-icon"
import { ColorPicker } from "./ColorPicker"
import { FieldHelp } from "@host/components/ui/field-help"
import { APPEARANCES, ICONS, toneColor } from "./inAppOptions"
import { HoverTooltip } from "@ui/controls/hover-tooltip"

type Props = {
  icon: string
  tone: string
  accentColor: string
  onChange: (next: { icon: string; tone: string; accentColor: string }) => void
  disabled?: boolean
}

export function NotificationAppearancePicker({ icon, tone, accentColor, onChange, disabled = false }: Props) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(Boolean(accentColor))
  const chosen = APPEARANCES.find((option) => option.tone === tone)

  return <section className="rounded-lg border border-(--ib-line) bg-(--ib-surface) px-3" aria-label={t("ui.tpl.inapp.appearance")}>
    <div className="flex min-h-(--ib-control-h) items-center gap-1.5">
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}
        className="flex min-w-0 flex-1 items-center gap-2 self-stretch py-1 text-left text-sm focus-visible:outline-2 focus-visible:outline-(--ib-action)">
        <span className="font-semibold text-(--ib-ink)">{t("ui.tpl.inapp.appearance")}</span>
        {chosen && <span className="min-w-0 truncate text-(--ib-dim)">{t(chosen.labelKey)}</span>}
        <ChevronRight className={`ml-auto h-4 w-4 shrink-0 text-(--ib-dim) ${open ? "rotate-90" : ""}`} aria-hidden />
      </button>
      <FieldHelp title={t("ui.tpl.inapp.appearance")} text={t("ui.tpl.inapp.appearanceHelp")} />
    </div>
    {open && <div className="pb-3">
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5" role="radiogroup" aria-label={t("ui.tpl.inapp.appearance")}>
      {APPEARANCES.map((option) => <button key={option.tone} type="button" role="radio" aria-checked={tone === option.tone} disabled={disabled}
        onClick={() => onChange({ icon: option.icon, tone: option.tone, accentColor: "" })}
        className={`flex min-w-0 flex-col items-center gap-1.5 rounded-md border px-2 py-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--ib-action) disabled:cursor-not-allowed disabled:opacity-60 ${tone === option.tone ? "border-(--ib-action) bg-(--ib-soft) text-(--ib-ink)" : "border-(--ib-line) text-(--ib-dim) hover:bg-(--ib-soft)"}`}>
        <NotificationIcon icon={option.icon} tone={option.tone} accentColor="" size="sm" />
        <span>{t(option.labelKey)}</span>
      </button>)}
    </div>
    <button type="button" onClick={() => setDetailsOpen((value) => !value)} disabled={disabled} aria-expanded={detailsOpen}
      className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-(--ib-dim) hover:text-(--ib-ink) disabled:opacity-60">
      {t("ui.tpl.inapp.appearanceMore")} <ChevronDown className={`h-3.5 w-3.5 transition-transform ${detailsOpen ? "rotate-180" : ""}`} />
    </button>
    {detailsOpen && <div className="mt-3 space-y-4 border-t border-(--ib-line) pt-4">
      <div>
        <p className="mb-2 text-xs font-medium text-(--ib-ink)">{t("ui.tpl.inapp.icon")}</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("ui.tpl.inapp.icon")}>
          {ICONS.map((option) => <HoverTooltip key={option.value} text={t(option.labelKey)}><button type="button" role="radio" aria-checked={icon === option.value}
            onClick={() => onChange({ icon: option.value, tone, accentColor })} disabled={disabled} aria-label={t(option.labelKey)}
            className={`rounded-md border p-1.5 focus-visible:outline-2 focus-visible:outline-(--ib-action) disabled:opacity-60 ${icon === option.value ? "border-(--ib-action) bg-(--ib-soft)" : "border-(--ib-line) hover:bg-(--ib-soft)"}`}>
            <NotificationIcon icon={option.value} tone={tone} accentColor={accentColor} size="sm" />
          </button></HoverTooltip>)}
        </div>
      </div>
      <div>
        <div className="flex items-center gap-3">
          <ColorPicker label={t("ui.tpl.inapp.accentColor")} help={t("ui.tpl.inapp.accentHelp")} value={accentColor || toneColor(tone)} onChange={(value) => onChange({ icon, tone, accentColor: value })} />
          {accentColor && <button type="button" onClick={() => onChange({ icon, tone, accentColor: "" })} className="text-xs font-medium text-(--ib-action) hover:underline">{t("ui.tpl.inapp.accentClear")}</button>}
        </div>
      </div>
    </div>}
    </div>}
  </section>
}
