"use client"

import { useState } from "react"
import { useT } from "@/i18n/useT"
import { FilterBar } from "@ui/table/FilterBar"
import { ResetFilters } from "@ui/table/ResetFilters"
import { chosen, type FilterBag } from "@ui/table/filters"

const P = "admin.platformAnalytics.mail."

export type Choice = { key: string; values: { value: string; label: string }[] }

/** The server filters of one table, in its own frame: the chosen values by key. */
export function TableFilters({ choices, chosenValues, onChange }: { choices: Choice[]; chosenValues: Record<string, string[]>; onChange: (next: Record<string, string[]>) => void }) {
  const t = useT()
  const [pinned, setPinned] = useState<string[]>([])
  const bag: FilterBag = Object.fromEntries(choices.filter(({ key }) => chosenValues[key]?.length).map(({ key }) => [key, { op: "in" as const, v: chosenValues[key] }]))
  const change = (next: FilterBag) => onChange(Object.fromEntries(choices.map(({ key }) => [key, chosen(next, key)])))
  return <>
    <FilterBar defs={choices.map(({ key, values }) => ({ key, label: t(P + `filters.${key}`), type: "choice", ops: ["in"], options: values }))} bag={bag} onChange={change} pinned={pinned} onPinned={setPinned} />
    <ResetFilters active={Object.keys(bag).length > 0} onReset={() => change({})} />
  </>
}
