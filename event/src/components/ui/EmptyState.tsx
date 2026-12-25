import type {ReactNode} from "react";
import {EmptyPicture, type EmptyKind} from "@/components/state-pictures/StatePicture";

// The only empty state: a message centered in its block. A block that takes the place of a section names its picture:
// what is missing there, or "search" when a search or the person's own filters found nothing. Only a narrow place (a
// dropdown, a popover, a menu, a side block) keeps the small tray mark, by asking for it with `compact`. The block has
// the EventLoading size, so loading → empty never jumps.
// `action` is the one button of the state, centred under the message.
type EmptyLook =
  | { compact: true; tray?: never; picture?: never }
  // `tray`: the small mark at full size, for a popover that is as tall as the block it replaces.
  | { compact?: false; tray: true; picture?: never }
  | { compact?: false; tray?: never; picture: EmptyKind }

export function EmptyState({message, action, picture, compact = false, className = ""}: EmptyLook & {message: string; action?: ReactNode; className?: string}) {
    return <div data-empty-state className={`event-block-state${compact ? " event-block-state--compact" : ""} ib-empty${className ? ` ${className}` : ""}`}>
        {picture ? <EmptyPicture kind={picture} /> : (
            <span className="ib-empty__icon">
                <svg aria-hidden="true" viewBox="0 0 24 24">
                    <path d="M4.5 5.5h15L21.5 18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2l2-12.5Z" />
                    <path d="M3.5 14h4.7l1.5 2h4.6l1.5-2h4.7" />
                </svg>
            </span>
        )}
        <p className="ib-empty__text">{message}</p>
        {action && <div className="ib-empty__action">{action}</div>}
    </div>;
}
