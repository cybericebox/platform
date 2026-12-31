"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"

import type { DeployAnswer, DeployAnswerItem, DeployChoice } from "@/api/exercises/deploy"
import { CheckMark } from "@ui/controls/check-mark"
import { SelectMenu } from "@ui/controls/select-menu"

/** What is chosen: option ids, or for a matching table the right item of each left one. */
export type Choice = { options: string[]; matches: Record<string, string> }
export const NO_CHOICE: Choice = { options: [], matches: {} }

/** The body to check; null while it is not complete (nothing chosen, or a left item without its pair). */
export function choiceInput(answer: DeployAnswer, choice: Choice): DeployChoice | null {
  if (answer.Type !== "match") return choice.options.length ? { Options: choice.options } : null
  if (!answer.Left.length || answer.Left.some((item) => !choice.matches[item.ID])) return null
  return { Matches: answer.Left.map((item) => ({ Left: item.ID, Right: choice.matches[item.ID] })) }
}

/** The answer of the kinds that are chosen, not typed, looking as the participant sees it. */
export function ChoiceAnswer({ answer, value, onChange, name, describedBy }: {
  answer: DeployAnswer
  value: Choice
  onChange: (value: Choice) => void
  /** Names the radio group, unique per task. */
  name: string
  describedBy?: string
}) {
  const t = useT()
  if (answer.Type === "match") return <MatchTable answer={answer} value={value} onChange={onChange} describedBy={describedBy} />
  const many = answer.Type === "many"
  return <fieldset className="mt-2 flex min-w-0 flex-col gap-1" aria-describedby={describedBy}>
    <legend className="sr-only">{t(many ? "ed.d.answer.chooseMany" : "ed.d.answer.chooseOne")}</legend>
    {answer.Options.map((option) => many
      // The design system's mark over a native box: a saved choice keeps its dark mark when it can no longer be changed.
      ? <label key={option.ID} className="relative flex min-h-8 cursor-pointer items-start gap-2 rounded-md border border-border px-3 py-2 text-sm leading-5 text-foreground hover:bg-muted/40 has-[:disabled]:cursor-default [overflow-wrap:anywhere]">
        <input type="checkbox" className="peer absolute mt-0.5 h-4 w-4 opacity-0" checked={value.options.includes(option.ID)}
          onChange={(event) => onChange({ ...value, options: event.target.checked ? [...value.options, option.ID] : value.options.filter((id) => id !== option.ID) })} />
        <CheckMark checked={value.options.includes(option.ID)} className="mt-0.5 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2" />
        <span className="min-w-0">{option.Text}</span>
      </label>
      : <label key={option.ID} className="relative flex min-h-8 cursor-pointer items-start gap-2 rounded-md border border-border px-3 py-2 text-sm leading-5 text-foreground hover:bg-muted/40 has-[:disabled]:cursor-default [overflow-wrap:anywhere]">
        <input type="radio" name={name} className="peer absolute mt-0.5 h-4 w-4 opacity-0" checked={value.options[0] === option.ID} onChange={() => onChange({ ...value, options: [option.ID] })} />
        <span aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 rounded-full border border-input bg-background peer-checked:border-4 peer-checked:border-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2" />
        <span className="min-w-0">{option.Text}</span>
      </label>)}
  </fieldset>
}

/** One right item belongs to one left item: choosing a taken one moves it, and `from` names the row that lost it. */
function pairItem(matches: Record<string, string>, left: string, right: string): { matches: Record<string, string>; from: string | null } {
  const from = Object.keys(matches).find((other) => other !== left && matches[other] === right) ?? null
  const next = { ...matches, [left]: right }
  if (from) delete next[from]
  return { matches: next, from }
}

/** A real table, no dragging: each left item is a row header with one list of the right items beside it. */
function MatchTable({ answer, value, onChange, describedBy }: { answer: DeployAnswer; value: Choice; onChange: (value: Choice) => void; describedBy?: string }) {
  const t = useT()
  const textOf = (items: DeployAnswerItem[], id: string) => items.find((item) => item.ID === id)?.Text ?? ""
  // What a screen reader hears when a choice moved away from another row.
  const [moved, setMoved] = useState("")
  function choose(row: string, chosen: string) {
    const next = pairItem(value.matches, row, chosen)
    setMoved(next.from ? t("ed.d.answer.moved", { item: textOf(answer.Left, next.from) }) : "")
    onChange({ ...value, matches: next.matches })
  }
  return <div className="mt-2">
    <table className="w-full table-fixed border-collapse text-sm" aria-describedby={describedBy}>
      <thead className="max-sm:sr-only"><tr className="text-left text-xs text-muted-foreground">
        <th scope="col" className="pb-2 font-medium">{t("ed.d.answer.item")}</th><th scope="col" className="pb-2 font-medium">{t("ed.d.answer.pair")}</th>
      </tr></thead>
      <tbody>{answer.Left.map((row) => <tr key={row.ID} className="border-t border-border max-sm:block">
        <th scope="row" className="py-2 pr-3 text-left align-middle font-medium text-foreground [overflow-wrap:anywhere] max-sm:block max-sm:pb-0">{row.Text}</th>
        <td className="py-2 align-middle max-sm:block">
          <SelectMenu className="w-full" ariaLabel={t("ed.d.answer.pairFor", { item: row.Text })} placeholder={t("ed.d.answer.choosePair")}
            value={value.matches[row.ID] ?? ""} onChange={(chosen) => choose(row.ID, chosen)}
            options={answer.Right.map((item) => {
              const holder = Object.keys(value.matches).find((other) => other !== row.ID && value.matches[other] === item.ID)
              return { value: item.ID, label: holder ? t("ed.d.answer.taken", { text: item.Text, item: textOf(answer.Left, holder) }) : item.Text }
            })} />
        </td>
      </tr>)}</tbody>
    </table>
    <p className="sr-only" role="status">{moved}</p>
  </div>
}
