import { EmptyPicture, type EmptyKind } from "@/components/state-pictures/StatePicture"
import { cn } from "@/utils/cn"

// An empty collection. A whole section with nothing in it yet names its `picture`; a search or filter without results,
// a narrow block or a dropdown keeps the one quiet tray mark.
export function EmptyState({ message, picture, compact = false, className }: { message: string; picture?: EmptyKind; compact?: boolean; className?: string }) {
  return (
    <div data-empty-state className={cn("flex flex-col items-center justify-center px-4 text-center", compact ? "min-h-24 gap-2 py-4" : "min-h-40 gap-3 py-8", className)}>
      {picture && !compact ? <EmptyPicture kind={picture} /> : (
        <span className={cn("flex items-center justify-center rounded-xl border border-border bg-muted/30", compact ? "h-10 w-10" : "h-12 w-12")}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={cn("text-muted-foreground", compact ? "h-4 w-4" : "h-5 w-5")}>
            <path d="M4.5 5.5h15L21.5 18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2l2-12.5Z" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
            <path d="M3.5 14h4.7l1.5 2h4.6l1.5-2h4.7" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      )}
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
  )
}
