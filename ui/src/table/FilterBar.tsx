"use client"

import { useT } from "@host/i18n/useT"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import * as Popover from "@radix-ui/react-popover"
import { Pin, PinOff, Plus, X } from "lucide-react"
import { Button } from "@host/components/ui/button"
import { CheckChoice, DotChoice } from "@ui/table/dot-choice"
import { Input } from "@host/components/ui/input"
import { CONTROL_SHAPE } from "@host/components/ui/control"
import { SelectMenu } from "@ui/controls/select-menu"
import { t } from "@host/i18n/t"
import { useUserNames } from "@host/lib/userNames"
import { PersonSearch } from "./PersonSearch"
import { bagSignature, chipParts, defaultOp, isComplete, isValueless, opsOf, orderFacetOptions, withoutKey, type Cond, type FilterBag, type FilterDef, type Op } from "./filters"

export type Facets = Record<string, number> | null
/** Counts of a choice field's values under the other filters; null when they cannot be read (shown as «—»). */
export type FacetSource = (def: FilterDef, others: FilterBag) => Promise<Facets>

/** A list up to this long is shown whole; a longer one shows this many and gets a search. */
const SHORT_LIST = 10
const SEARCHED_LIST = 50

const opText = (op: Op) => t(`ui.table.op.${op}`)
const daysAgo = (days: number) => new Date(Date.now() - days * 86400e3).toISOString().slice(0, 10)
const countText = (count: number | null | undefined) => count === undefined ? "·" : count === null ? "—" : String(count)

function useFacets(def: FilterDef, bag: FilterBag, source: FacetSource | undefined, enabled: boolean) {
  const others = withoutKey(bag, def.key)
  const signature = `${def.key}|${bagSignature(others)}`
  const [state, setState] = useState<{ signature: string; counts: Facets } | null>(null)
  const latest = useRef({ others, def })
  useEffect(() => { latest.current = { others, def } })
  useEffect(() => {
    if (!enabled || !source || def.uncounted || def.type !== "choice") return
    let active = true
    source(latest.current.def, latest.current.others).then((counts) => { if (active) setState({ signature, counts }) }).catch(() => { if (active) setState({ signature, counts: null }) })
    return () => { active = false }
  }, [enabled, source, signature, def.type, def])
  if (!source || def.uncounted) return null
  return state?.signature === signature ? state.counts : undefined
}

function Editor({ def, cond, bag, facets, onChange }: { def: FilterDef; cond: Cond | undefined; bag: FilterBag; facets?: FacetSource; onChange: (cond: Cond | undefined) => void }) {
  const t = useT()
  const name = useId()
  const ops = opsOf(def)
  const op = cond?.op ?? defaultOp(def)
  const [draft, setDraft] = useState(cond?.v[0] ?? "")
  const [dates, setDates] = useState<string[]>(cond?.v ?? [])
  const setDate = (index: number, value: string) => { const next = [...dates]; next[index] = value; setDates(next); apply({ op, v: next }) }
  const counts = useFacets(def, bag, facets, true)
  // A long list of values gets its own search.
  const [find, setFind] = useState("")
  const long = (def.options?.length ?? 0) > SHORT_LIST
  const values = cond?.v ?? []
  // What was chosen before the list opened stands first, so it is seen without a search; a click never moves a row.
  const [first] = useState(() => new Set(values))
  const needle = find.trim().toLowerCase()
  const fitting = orderFacetOptions(def.options ?? [], counts).filter((option) => option.label.toLowerCase().includes(needle)).sort((a, b) => Number(first.has(b.value)) - Number(first.has(a.value)))
  const options = long ? fitting.slice(0, Math.max(SHORT_LIST, needle ? SEARCHED_LIST : first.size)) : fitting
  const apply = (next: Cond | undefined) => onChange(next && isComplete(next) ? next : undefined)
  return <div className="flex w-72 max-w-full flex-col gap-3">
    {ops.length > 1 && <SelectMenu value={op} onChange={(next) => { const o = next as Op; apply({ op: o, v: isValueless(o) ? [] : values }) }} ariaLabel={t("ui.table.filterOperator")}
      options={ops.map((o) => ({ value: o, label: opText(o) }))} className="text-sm" />}
    {def.type === "person" && <PersonSearch values={values} label={def.label} onChange={(ids) => apply({ op: "in", v: ids })} />}
    {!isValueless(op) && def.type === "choice" && long && <Input type="search" value={find} onChange={(event) => setFind(event.target.value)} placeholder={t("ui.table.valueSearch")} aria-label={t("ui.table.valueSearch")} />}
    {!isValueless(op) && def.type === "choice" && <ul role={def.single ? "radiogroup" : undefined} aria-label={def.label} className="-mx-2 -my-1 flex max-h-64 flex-col overflow-y-auto px-0.5 py-0.5">
      {options.length === 0 && <li className="py-3 text-sm text-(--ib-dim)">{t("ui.table.nothingFound")}</li>}
      {options.map((option) => {
        const label = option.hint ? <>{option.label}<span className="block text-xs leading-4 text-(--ib-dim)">{option.hint}</span></> : option.label
        const picked = values.includes(option.value)
        const trailing = facets && !def.uncounted && <span className={`text-xs leading-5 tabular-nums text-(--ib-dim) ${option.count === 0 ? "opacity-50" : ""}`}>{countText(option.count)}</span>
        return <li key={option.value}>{def.single
          ? <DotChoice name={name} checked={picked} label={label} trailing={trailing} onPick={() => apply({ op, v: [option.value] })} />
          : <CheckChoice checked={picked} label={label} trailing={trailing} onPick={() => apply({ op, v: picked ? values.filter((x) => x !== option.value) : [...values, option.value] })} />}</li>
      })}
    </ul>}
    {!isValueless(op) && def.type === "choice" && options.length < fitting.length && <p className="text-xs text-(--ib-dim)">{t("ui.table.valuesShown", { shown: options.length, total: fitting.length })}</p>}
    {!isValueless(op) && def.type === "boolean" && <div role="radiogroup" aria-label={def.label} className="-mx-2 -my-1 flex flex-col">
      {["true", "false"].map((value) => <DotChoice key={value} name={name} checked={values[0] === value} label={t(value === "true" ? "ui.table.yes" : "ui.table.no")} onPick={() => apply({ op: "is", v: [value] })} />)}
    </div>}
    {def.type === "date" && <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">{[7, 30, 90].map((days) => <Button key={days} type="button" variant="outline" onClick={() => { setDates([daysAgo(days)]); apply({ op: "after", v: [daysAgo(days)] }) }}>{t("ui.table.lastDays", { count: days })}</Button>)}</div>
      <Input type="date" value={dates[0] ?? ""} aria-label={t(op === "between" ? "ui.table.dateFrom" : "ui.table.date")} onChange={(event) => setDate(0, event.target.value)} />
      {op === "between" && <Input type="date" value={dates[1] ?? ""} aria-label={t("ui.table.dateTo")} onChange={(event) => setDate(1, event.target.value)} />}
    </div>}
    {!isValueless(op) && (def.type === "number" || def.type === "text") && <form method="post" className="flex gap-2" onSubmit={(event) => { event.preventDefault(); apply({ op, v: [draft.trim()] }) }}>
      <Input value={draft} inputMode={def.type === "number" ? "numeric" : undefined} onChange={(event) => setDraft(event.target.value)} aria-label={def.label} />
      <Button type="submit" className="shrink-0" disabled={draft.trim() === ""}>{t("ui.table.apply")}</Button>
    </form>}
  </div>
}

/**
 * Composable filters (the model of nexus FilterControls.jsx): each active filter is a chip with its editor (operator +
 * value by type); "+ Add filter" opens a searchable list of the table's fields; a chip can be pinned so it stays even
 * with no value. The page declares its fields once (FilterDef); the bag lives in the address (`f.<key>`).
 */
export function FilterBar({ defs, bag, onChange, pinned, onPinned, facets }: {
  defs: readonly FilterDef[]
  bag: FilterBag
  onChange: (bag: FilterBag) => void
  pinned: string[]
  onPinned: (keys: string[]) => void
  facets?: FacetSource
}) {
  const t = useT()
  const [pending, setPending] = useState<string[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [search, setSearch] = useState("")
  const byKey = useMemo(() => new Map(defs.map((d) => [d.key, d])), [defs])
  const people = useUserNames(defs.filter((def) => def.type === "person").flatMap((def) => bag[def.key]?.v ?? []))
  const chipKeys = [...new Set([...pinned, ...Object.keys(bag), ...pending])].filter((key) => byKey.has(key))
  const addable = defs.filter((d) => !chipKeys.includes(d.key) && d.label.toLowerCase().includes(search.trim().toLowerCase()))

  function set(def: FilterDef, cond: Cond | undefined) {
    const next = { ...bag }
    if (cond) next[def.key] = cond
    else delete next[def.key]
    onChange(next)
    if (cond) setPending((keys) => keys.filter((key) => key !== def.key))
  }
  // Clearing a chip drops its value and, unless it is pinned, the chip itself.
  function clear(def: FilterDef) {
    set(def, undefined)
    setPending((keys) => keys.filter((key) => key !== def.key))
    if (open === def.key) setOpen(null)
  }

  return <div className="flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label={t("ui.table.filters")}>
    {chipKeys.map((key) => {
      const def = byKey.get(key)!
      const cond = bag[key]
      const parts = chipParts(def.type === "person" ? { ...def, options: cond?.v.map((id) => ({ value: id, label: people[id]?.name ?? id.slice(0, 8) })) } : def, cond, opText, t("ui.table.yes"), t("ui.table.no"), t("ui.table.any"))
      const isPinned = pinned.includes(key)
      return <Popover.Root key={key} open={open === key} onOpenChange={(next) => setOpen(next ? key : null)}>
        <span className={`inline-flex items-center overflow-hidden ${CONTROL_SHAPE}${cond ? " !border-[var(--ib-action)] !bg-[var(--ib-soft)]" : ""}`} data-filter={key}>
          <Popover.Trigger asChild>
            <button type="button" className="inline-flex h-full max-w-64 items-center gap-1.5 truncate pl-3 pr-2 hover:bg-(--ib-hover)" aria-label={t("ui.table.filterEdit", { name: def.label })}>
              <span className="font-medium">{parts.key}</span>{parts.op && <span className="text-(--ib-dim)">{parts.op}</span>}<span className={cond ? "truncate" : "truncate text-(--ib-dim)"}>{parts.value}</span>
            </button>
          </Popover.Trigger>
          <button type="button" className="inline-flex h-full w-8 items-center justify-center text-(--ib-dim) hover:bg-(--ib-hover)" aria-label={t(isPinned ? "ui.table.filterUnpin" : "ui.table.filterPin", { name: def.label })} onClick={() => onPinned(isPinned ? pinned.filter((k) => k !== key) : [...pinned, key])}>
            {isPinned ? <PinOff aria-hidden="true" className="h-3.5 w-3.5" /> : <Pin aria-hidden="true" className="h-3.5 w-3.5" />}
          </button>
          <button type="button" className="inline-flex h-full w-8 items-center justify-center text-(--ib-dim) hover:bg-(--ib-hover)" aria-label={t("ui.table.filterRemove", { name: def.label })} onClick={() => clear(def)}>
            <X aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        </span>
        <Popover.Portal>
          <Popover.Content align="start" sideOffset={6} collisionPadding={12} className="z-50 rounded-lg border border-(--ib-line) bg-(--ib-raised) p-3 text-(--ib-body) outline-none">
            <Editor def={def} cond={cond} bag={bag} facets={facets} onChange={(next) => set(def, next)} />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    })}
    <Popover.Root open={adding} onOpenChange={(next) => { setAdding(next); if (!next) setSearch("") }}>
      <Popover.Trigger asChild>
        <Button type="button" variant="ghost" className="px-3 text-sm text-(--ib-dim)" disabled={defs.every((d) => chipKeys.includes(d.key)) && !adding}><Plus aria-hidden="true" className="h-4 w-4" />{t("ui.table.addFilter")}</Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} collisionPadding={12} onCloseAutoFocus={(event) => event.preventDefault()} className="z-50 flex max-h-[min(70dvh,26rem)] w-72 max-w-full flex-col gap-2 rounded-lg border border-(--ib-line) bg-(--ib-raised) p-3 text-(--ib-body) outline-none">
          <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("ui.table.addFilterSearch")} aria-label={t("ui.table.addFilterSearch")} />
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {addable.length === 0 && <li className="px-2 py-3 text-sm text-(--ib-dim)">{t("ui.table.addFilterNone")}</li>}
            {addable.map((def) => <li key={def.key}>
              <button type="button" className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-(--ib-hover)"
                onClick={() => { setPending((keys) => [...keys, def.key]); setAdding(false); setSearch(""); window.setTimeout(() => setOpen(def.key), 0) }}>
                <span>{def.label}</span><span className="text-xs text-(--ib-dim)">{countText(null)}</span>
              </button>
            </li>)}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  </div>
}
