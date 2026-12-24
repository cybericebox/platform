import type {ReactNode} from "react";
import {EmptyPicture, type EmptyKind} from "@/components/state-pictures/StatePicture";

// The only empty state: a message centered in its block. A whole section with nothing in it yet names its `picture`;
// a search or filter without results, a narrow block or a dropdown keeps the one fixed tray icon. Only the message changes with context. The
// block has the EventLoading size, so loading → empty never jumps.
// `action` is the one button of the state, centred under the message.
export function EmptyState({message, action, picture, compact = false, className = ""}: {message: string; action?: ReactNode; picture?: EmptyKind; compact?: boolean; className?: string}) {
    return <div data-empty-state className={`event-block-state${compact ? " event-block-state--compact" : ""} ib-empty${className ? ` ${className}` : ""}`}>
        {picture && !compact ? <EmptyPicture kind={picture} /> : (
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
