import type { ReactNode } from "react"

/** One of many in a list: the chosen row has a filled dot in the reserved column (several at once take the Checkbox). */
export function DotChoice({ name, checked, label, onPick }: { name: string; checked: boolean; label: ReactNode; onPick: () => void }) {
  return <label className="relative flex min-w-0 cursor-pointer items-start gap-2 rounded-sm text-sm leading-snug has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
    <input type="radio" name={name} checked={checked} onChange={onPick} className="sr-only" />
    <span aria-hidden="true" className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">{checked && <span className="h-2 w-2 rounded-full bg-[var(--ib-action)]" />}</span>
    <span className="min-w-0 break-words">{label}</span>
  </label>
}
