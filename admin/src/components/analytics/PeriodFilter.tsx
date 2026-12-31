"use client"

import { useT } from "@/i18n/useT"
import { useId, useState } from "react"
import * as Popover from "@radix-ui/react-popover"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Segmented } from "@/components/ui/segmented"
import { SelectMenu } from "@ui/controls/select-menu"
import { FilterDate, filterDateText } from "@/components/ui/filter-date"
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
  const range = custom && period.custom ? `${filterDateText(period.custom.from)} – ${filterDateText(period.custom.to)}` : t("admin.platformAnalytics.period.custom")
  const options = [...PERIOD_PRESETS.map((value) => ({ value, label: t(`admin.platformAnalytics.period.${value}`) })), { value: "custom" as const, label: range }]
  const choose = (value: PlatformPeriod["preset"]) => { if (value === "custom") setOpen(true); else period.setPreset(value) }
  return <>
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <div className="max-w-full">
          {/* Five choices do not stand in one row of a phone: there they are our drop-down list. */}
          <div className="max-sm:hidden"><Segmented<PlatformPeriod["preset"]> label={t("admin.platformAnalytics.period.label")} value={period.preset} onChange={choose} options={options} /></div>
          <div className="sm:hidden"><SelectMenu ariaLabel={t("admin.platformAnalytics.period.label")} value={period.preset} options={options} onChange={(value) => choose(value as PlatformPeriod["preset"])} /></div>
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content onFocusOutside={(event) => event.preventDefault()} align="end" sideOffset={6} collisionPadding={12} className="z-50 flex w-64 max-w-full flex-col gap-3 rounded-lg border border-border bg-popover p-3 text-popover-foreground outline-none">
          <div className="flex flex-col gap-1 text-sm"><span aria-hidden="true">{t("ui.table.dateFrom")}</span><FilterDate value={from} label={t("ui.table.dateFrom")} onChange={setFrom} /></div>
          <div className="flex flex-col gap-1 text-sm"><span aria-hidden="true">{t("ui.table.dateTo")}</span><FilterDate value={to} label={t("ui.table.dateTo")} onChange={setTo} /></div>
          {from && to && !valid && <p role="alert" className="text-xs text-destructive">{t("admin.platformAnalytics.period.rangeError")}</p>}
          <Button type="button" disabled={!valid} onClick={() => { period.setCustom(from, to); setOpen(false) }}>{t("ui.table.apply")}</Button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
    <label htmlFor={compareID} className="inline-flex items-center gap-2 text-sm text-foreground">
      <Switch id={compareID} checked={period.compare} onCheckedChange={period.setCompare} />
      {t("admin.platformAnalytics.period.compare")}
    </label>
  </>
}
