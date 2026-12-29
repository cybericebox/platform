import { UserSearch } from "lucide-react"

/** A search of people with no answer: the sign of the block, what happened, what to type. */
export function NobodyFound({ title, hint }: { title: string; hint?: string }) {
  return <div role="status" className="flex flex-col items-center gap-1 px-4 py-5 text-center">
    <UserSearch aria-hidden="true" strokeWidth={1.25} className="h-8 w-8 text-(--ib-dim)" />
    <p className="m-0 text-sm font-medium text-(--ib-ink)">{title}</p>
    {hint && <p className="m-0 text-xs text-(--ib-dim)">{hint}</p>}
  </div>
}
