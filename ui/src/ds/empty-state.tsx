import type {ReactNode} from "react";
import {DeadLinkPicture, EmptyPicture, type EmptyKind} from "../state-pictures/StatePicture";
import {EmptySign, type SignKind} from "../controls/empty-sign";

// The only empty state: a message centered in its block. A block that takes the place of a section names its picture:
// what is missing there, or "search" when a search or the person's own filters found nothing. A small place (a
// drop-down, a popover, a menu, a side block) names the kind of what it holds and shows its sign. "deadlink" is for an
// invitation or a link that no longer works. The block has
// the EventLoading size, so loading → empty never jumps.
// `action` is the one button of the state, centred under the message.
type EmptyLook =
  | { kind: SignKind; search?: boolean; compact?: boolean; picture?: never }
  | { kind?: never; search?: never; compact?: false; picture: EmptyKind | "deadlink" }

export function EmptyState({message, action, picture, kind, search, compact = false, className = ""}: EmptyLook & {message: string; action?: ReactNode; className?: string}) {
    return <div data-empty-state className={`event-block-state${compact ? " event-block-state--compact" : ""} ib-empty${className ? ` ${className}` : ""}`}>
        {picture ? <>{picture === "deadlink" ? <DeadLinkPicture /> : <EmptyPicture kind={picture} />}<p className="ib-empty__text">{message}</p></>
            : <EmptySign kind={kind} search={search} title={message} className="p-0" />}
        {action && <div className="ib-empty__action">{action}</div>}
    </div>;
}
