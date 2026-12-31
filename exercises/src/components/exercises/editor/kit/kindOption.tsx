import type { LucideIcon } from "lucide-react"
import type { SelectMenuOption } from "@ui/controls/select-menu"

/** A kind in a list: its small line icon beside the word, in the menu and in the closed field alike. */
export function kindOption({ icon: Icon, label, description, ...option }: SelectMenuOption & { icon: LucideIcon }): SelectMenuOption {
  const mark = <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
  return {
    ...option, label, description,
    content: <span className="flex min-w-0 items-start gap-2 py-0.5">
      <span className="flex h-5 items-center">{mark}</span>
      <span className="flex min-w-0 flex-col gap-0.5"><span className="whitespace-nowrap leading-5">{label}</span>{description && <span className="whitespace-normal text-xs leading-snug text-(--ib-dim)">{description}</span>}</span>
    </span>,
    triggerContent: <span className="flex min-w-0 items-center gap-2">{mark}<span className="truncate">{label}</span></span>,
  }
}
