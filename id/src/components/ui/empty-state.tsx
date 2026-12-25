import { EmptyPicture, type EmptyKind } from "@/components/state-pictures/StatePicture"
import type { ReactNode } from "react"
import { cn } from "@/utils/cn"

// Only a narrow place (a dropdown, a popover, a menu, a side block) keeps the small tray mark, by asking for it with
// `compact`. A block that takes the place of a section names its picture: what is missing there, or "search" when a
// search or the person's own filters found nothing.
type EmptyLook =
  | { compact: true; tray?: never; picture?: never }
  // `tray`: the small mark at full size, for a popover that is as tall as the block it replaces.
  | { compact?: false; tray: true; picture?: never }
  | { compact?: false; tray?: never; picture: EmptyKind }
// Fills its block and centers on both axes.
export function EmptyState({ message, picture, compact = false, action, className }: EmptyLook & { message: string; action?: ReactNode; className?: string }) {
  return (
    <div data-empty-state className={cn("flex w-full flex-col items-center justify-center px-4 text-center", compact ? "min-h-24 gap-2 py-4" : "min-h-40 gap-3 py-8", className)}>
      {picture ? <EmptyPicture kind={picture} /> : (
      <span className={cn("flex items-center justify-center rounded-xl border border-line bg-soft", compact ? "h-10 w-10" : "h-12 w-12")}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={cn("text-dim", compact ? "h-4 w-4" : "h-5 w-5")}>
          <path d="M4.5 5.5h15L21.5 18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2l2-12.5Z" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
          <path d="M3.5 14h4.7l1.5 2h4.6l1.5-2h4.7" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      )}
      <p className="text-sm text-dim">{message}</p>
      {action}
    </div>
  )
}
