import { EmptyPicture, type EmptyKind } from "@ui/state-pictures/StatePicture"
import type { ReactNode } from "react"
import { cn } from "@host/utils/cn"
import { EmptySign, type SignKind } from "./empty-sign"

// A block that takes the place of a section names its picture: what is missing there, or "search" when a search or the
// person's own filters found nothing. A small place (a drop-down, a popover, a menu, a side block) names the kind of
// what it holds and shows its sign (see empty-sign).
type EmptyLook =
  | { kind: SignKind; /** A search found nothing. */ search?: boolean; /** The small block; without it, a popover as tall as the block it replaces. */ compact?: boolean; picture?: never }
  | { kind?: never; search?: never; compact?: false; picture: EmptyKind }

export function EmptyState({ message, picture, kind, search, compact = false, action, className }: EmptyLook & { message: string; action?: ReactNode; className?: string }) {
  return (
    <div data-empty-state className={cn("flex flex-col items-center justify-center px-4 text-center", compact ? "min-h-24 gap-2 py-4" : "min-h-40 gap-3 py-8", className)}>
      {picture ? <><EmptyPicture kind={picture} /><p className="text-sm text-muted-foreground">{message}</p></>
        : <EmptySign kind={kind} search={search} title={message} className="p-0" />}
      {action}
    </div>
  )
}
