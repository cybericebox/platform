"use client"

// One field that takes values in and out at the same time (tags): a click takes a value in, the second excludes it, the
// third clears. The state is said in words for a screen reader, the mark is for the eye.
import { unglue } from "@ui/i18n/shortWords"
import { HoverTooltip } from "@ui/controls/hover-tooltip"
import { Segmented } from "@ui/controls/segmented"
import { useState } from "react"
import { useT } from "@host/i18n/useT"
import { SearchInput } from "./search-input"
import { ListArea, type OptionsState } from "./ListArea"
import type { SignKind } from "../controls/empty-sign"
import { CheckMark } from "../controls/check-mark"
import type { FilterOption, Op } from "./filters"

const SHORT_LIST = 10
const SEARCHED_LIST = 50

export type PairValue = { include: string[]; exclude: string[]; op: Op }

export function PairChoice({ label, options, value, onChange, emptyText, state: source, kind }: { label: string; options: readonly FilterOption[]; value: PairValue; onChange: (value: PairValue) => void; emptyText?: string; state?: OptionsState; kind?: SignKind }) {
  const t = useT()
  const { include, exclude, op } = value
  const [find, setFind] = useState("")
  const [said, setSaid] = useState("")  // What was chosen before the list opened stands first; a click never moves a row.
  const [first] = useState(() => new Set([...include, ...exclude]))
  const needle = find.trim().toLowerCase()
  const fitting = options.filter((option) => unglue(option.label).toLowerCase().includes(needle)).sort((a, b) => Number(first.has(b.value)) - Number(first.has(a.value)))
  const long = options.length > SHORT_LIST
  const shown = long ? fitting.slice(0, Math.max(SHORT_LIST, needle ? SEARCHED_LIST : first.size)) : fitting
  const stateOf = (item: string) => include.includes(item) ? "in" : exclude.includes(item) ? "out" : "none"
  // What the next click does with a row in this state.
  const next = (state: string) => t(`ui.table.pair.tip.${state}`)
  const say = (item: FilterOption, state: string) => t(`ui.table.pair.${state}`, { name: item.label })

  function step(item: FilterOption) {
    const state = stateOf(item.value)
    const nextInclude = state === "none" ? [...include, item.value] : include.filter((x) => x !== item.value)
    const nextExclude = state === "in" ? [...exclude, item.value] : exclude.filter((x) => x !== item.value)
    setSaid(say(item, state === "none" ? "in" : state === "in" ? "out" : "none"))
    // «any» and «every» differ from two values on; below that the choice goes back to the usual one.
    onChange({ include: nextInclude, exclude: nextExclude, op: nextInclude.length < 2 ? "in" : op })
  }

  return <>
    {/* A phone has no hover: the line says what the tip says beside a row elsewhere. */}
    <p className="hidden text-xs text-(--ib-dim) pointer-coarse:block">{t("ui.table.pair.help")}</p>
    {include.length > 1 && <Segmented ariaLabel={t("ui.table.pair.match")} block value={op} onChange={(match) => onChange({ include, exclude, op: match as PairValue["op"] })}
      options={(["in", "all"] as const).map((match) => ({ value: match, label: t(`ui.table.pair.match.${match}`) }))} />}
    {long && <SearchInput className="w-full flex-none lg:max-w-none" value={find} onChange={setFind} label={t("ui.table.valueSearch")} clearLabel={t("ui.table.searchClear")} />}
    <ListArea tall={long} {...source} kind={kind} empty={shown.length === 0} emptyText={emptyText ?? t("ui.table.nothingFound")}>
    <ul aria-label={label} className="-mx-2 -my-1 flex max-h-64 flex-col overflow-y-auto px-0.5 py-0.5">
      {shown.map((option) => {
        const state = stateOf(option.value)
        return <li key={option.value}>
          <HoverTooltip text={next(state)} alignTo="[data-tip-at]" passive describe className="flex w-full min-w-0"><button type="button" aria-label={say(option, state)} data-state={state} onClick={() => step(option)} className="flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm leading-5 hover:bg-(--ib-hover) focus-visible:bg-(--ib-hover) focus-visible:ring-2 focus-visible:ring-(--ib-action)">
            <CheckMark checked={state === "in"} excluded={state === "out"} className="mt-0.5" />
            <span data-tip-at className={state === "out" ? "min-w-0 flex-1 break-words text-(--ib-dim)" : "min-w-0 flex-1 break-words"}>{option.label}</span>
          </button></HoverTooltip>
        </li>
      })}
    </ul>
    </ListArea>
    {/* Its line is kept for a long list, so the menu does not jump when a search leaves few. */}
    {long && <p className={shown.length < fitting.length ? "text-xs text-(--ib-dim)" : "invisible text-xs"}>{t("ui.table.valuesShown", { shown: shown.length, total: fitting.length })}</p>}
    <p role="status" className="sr-only">{said}</p>
  </>
}
