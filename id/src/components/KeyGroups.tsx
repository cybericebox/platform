import { groupSecret } from "@/lib/stepUp"
import { cn } from "@/utils/cn"

// A secret key to type in: groups of four never break. The usual 32 characters stand as two even lines of four
// groups; any other length wraps between groups only. The characters carry no spaces, so a selection copies the key.
export function KeyGroups({ secret, className }: { secret: string; className?: string }) {
  const groups = groupSecret(secret).split(" ")
  return (
    <code className={cn("select-all rounded-md border bg-paper px-3 py-2 font-mono text-sm text-ink", groups.length === 8 ? "grid grid-cols-4 justify-items-center gap-x-3" : "flex min-w-0 flex-wrap gap-x-3", className)}>
      {groups.map((group, index) => (
        // the groups of one key never reorder, and two may be equal
        // eslint-disable-next-line @eslint-react/no-array-index-key
        <span key={index} className="whitespace-nowrap">{group}</span>
      ))}
    </code>
  )
}
