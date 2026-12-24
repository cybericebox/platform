"use client"

import { useT } from "@/i18n/useT"
import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { FieldHelp } from "@/components/ui/field-help"
import { FilterBar } from "@/components/table/FilterBar"
import { ResetFilters } from "@/components/table/ResetFilters"
import { isComplete, type FilterBag, type FilterDef } from "@/components/table/filters"
import { Switch } from "@/components/ui/switch"
import { notifChannelLabel } from "@/utils/notifType"
import { transportLabel, typeLabel } from "./labels"
import type { MailChannel, MailFilters, MailOptions } from "./types"

const CHANNELS: MailChannel[] = ["email", "in_app"]

const P = "admin.platformAnalytics.mail."

/** Channel, transport and type selects (the admin select menu), the test-sends switch and a manual reload. The transport belongs to email, so it is hidden for in-app. */
export function MailFiltersBar({ filters, options, onChange, onReload, busy }: { filters: MailFilters; options: MailOptions; onChange: (next: MailFilters) => void; onReload: () => void; busy: boolean }) {
  const t = useT()
  const testsId = useId()
  const [pinned, setPinned] = useState<string[]>([])
  const choice = (key: string, values: { value: string; label: string }[]): FilterDef => ({ key, label: t(P + `filters.${key}`), type: "choice", single: true, ops: ["in"], options: values })
  const defs = [
    choice("channel", CHANNELS.map((value) => ({ value, label: notifChannelLabel(value) }))),
    // Only a letter has a transport.
    ...(filters.channel !== "in_app" ? [choice("transport", options.Transports.map((value) => ({ value, label: transportLabel(value) })))] : []),
    choice("type", options.Types.map((value) => ({ value, label: typeLabel(value) }))),
  ]
  const bag: FilterBag = Object.fromEntries((["channel", "transport", "type"] as const).filter((key) => filters[key]).map((key) => [key, { op: "in" as const, v: [filters[key]] }]))
  function setBag(next: FilterBag) {
    const value = (key: string) => isComplete(next[key]) ? next[key].v[0] : ""
    onChange({ ...filters, channel: value("channel") as MailFilters["channel"], transport: value("channel") === "in_app" ? "" : value("transport"), type: value("type") })
  }
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2"><FilterBar defs={defs} bag={bag} onChange={setBag} pinned={pinned} onPinned={setPinned} /><ResetFilters active={Object.keys(bag).length > 0} onReset={() => setBag({})} /></div>
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <label htmlFor={testsId} className="inline-flex items-center gap-2 text-sm text-foreground">
        <Switch id={testsId} checked={filters.includeTests} onCheckedChange={(includeTests) => onChange({ ...filters, includeTests })} />
        {t(P + "filters.includeTests")}
      </label>
      <FieldHelp text={t(P + "filters.includeTestsHint")} />
    </div>
    <Button type="button" variant="outline" size="sm" busy={busy} busyLabel={t("busy.updating")} onClick={onReload}>{t(P + "reload")}</Button>
  </div>
}
