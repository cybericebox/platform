import { Check, Minus } from "lucide-react"
import { cn } from "@host/utils/cn"

/** The mark of an item where several can be chosen in a menu or a drop-down list: an empty circle, with a check when chosen. */
export function CheckMark({ checked, excluded = false, className }: { checked: boolean; /** Taken out: a minus. */ excluded?: boolean; className?: string }) {
  return <span aria-hidden="true" data-checked={checked} data-excluded={excluded || undefined} className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded-full border", checked ? "border-(--ib-action) bg-(--ib-action) text-(--ib-on-action)" : excluded ? "border-(--ib-dim) text-(--ib-dim)" : "border-(--ib-control)", className)}>
    {checked && <Check className="h-3 w-3" strokeWidth={3} />}
    {excluded && <Minus className="h-3 w-3" strokeWidth={3} />}
  </span>
}
