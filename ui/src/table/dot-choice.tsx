import type { ReactNode } from "react"
import { cn } from "@host/utils/cn"
import { CheckMark } from "../controls/check-mark"

const ROW = "relative flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm leading-5 hover:bg-(--ib-hover) has-[:focus-visible]:bg-(--ib-hover) has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-(--ib-action)"

type Choice = { disabled?: boolean; checked: boolean; label: ReactNode; onPick: () => void; /** At the end of the row: a count. */ trailing?: ReactNode }

function Row({ input, mark, label, trailing }: { input: ReactNode; mark?: ReactNode; label: ReactNode; trailing?: ReactNode }) {
  return <label className={ROW}>
    {input}
    {mark}
    <span className="min-w-0 flex-1 break-words">{label}</span>
    {trailing}
  </label>
}

/** A row of a list where one is chosen: the chosen one has a filled dot in the reserved column. The whole row is the target. */
export function DotChoice({ name, checked, label, onPick, trailing }: Choice & { name: string }) {
  return <Row label={label} trailing={trailing} input={<input type="radio" name={name} checked={checked} onChange={onPick} className="sr-only" />}
    mark={<span aria-hidden="true" className="flex h-5 w-4 shrink-0 items-center justify-center"><span className={cn("h-2 w-2 rounded-full", checked && "bg-[var(--ib-action)]")} /></span>} />
}

/** The same row where several can be chosen: the round mark in the same column. */
export function CheckChoice({ checked, label, onPick, trailing, disabled, tabIndex }: Choice & { tabIndex?: number }) {
  return <Row label={label} trailing={trailing} input={<input type="checkbox" tabIndex={tabIndex} disabled={disabled} checked={checked} onChange={onPick} className="sr-only" />}
    mark={<CheckMark checked={checked} className={cn("mt-0.5", disabled && "opacity-50")} />} />
}
