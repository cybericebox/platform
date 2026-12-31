"use client"

import { useT } from "@/i18n/useT"
import { useId, useState } from "react"
import * as Popover from "@radix-ui/react-popover"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { CONTROL_SHAPE } from "@/components/ui/control"
import { customRange, PERIOD_PRESETS } from "./period"
import type { PlatformPeriod } from "./usePlatformPeriod"

/** Period presets (7 / 30 / 90 days / all time), a custom date range and "Compare with the previous period". */
export function PeriodFilter({ period }: { period: Pick<PlatformPeriod, "preset" | "custom" | "compare" | "setPreset" | "setCustom" | "setCompare"> }) {
  const t = useT()
  const [from, setFrom] = useState(period.custom?.from ?? "")
  const [to, setTo] = useState(period.custom?.to ?? "")
  const [open, setOpen] = useState(false)
  const valid = customRange(from, to) !== null
  const custom = period.preset === "custom"
  const compareID = useId()
  // A phone: one line each, scrolled sideways when they do not fit.
  const segment = (active: boolean) => `h-full shrink-0 whitespace-nowrap px-2 sm:px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${active ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`
  return <>
    <div role="group" aria-label={t("admin.platformAnalytics.period.label")} className={`inline-flex max-w-full overflow-x-auto [scrollbar-width:none] ${CONTROL_SHAPE}`}>
      {PERIOD_PRESETS.map((value) => <button key={value} type="button" data-in-field aria-pressed={value === period.preset} onClick={() => period.setPreset(value)} className={segment(value === period.preset)}>{t(`admin.platformAnalytics.period.${value}`)}</button>)}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild><button type="button" data-in-field aria-pressed={custom} className={segment(custom)}>{custom && period.custom ? `${period.custom.from} – ${period.custom.to}` : t("admin.platformAnalytics.period.custom")}</button></Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="end" sideOffset={6} collisionPadding={12} className="z-50 flex w-64 max-w-full flex-col gap-3 rounded-lg border border-border bg-popover p-3 text-popover-foreground outline-none">
            <label className="flex flex-col gap-1 text-sm">{t("ui.table.dateFrom")}<Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
            <label className="flex flex-col gap-1 text-sm">{t("ui.table.dateTo")}<Input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
            {from && to && !valid && <p role="alert" className="text-xs text-destructive">{t("admin.platformAnalytics.period.rangeError")}</p>}
            <Button type="button" disabled={!valid} onClick={() => { period.setCustom(from, to); setOpen(false) }}>{t("ui.table.apply")}</Button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
    <label htmlFor={compareID} className="inline-flex items-center gap-2 text-sm text-foreground">
      <Switch id={compareID} checked={period.compare} onCheckedChange={period.setCompare} />
      {t("admin.platformAnalytics.period.compare")}
    </label>
  </>
}
