import type {ReactNode} from "react";
import {EventTooltip} from "@/components/ui/EventTooltip";

// A small action on the thing it acts on: an icon, its name in the tooltip and for screen readers.
export function IconAction({label, icon, onClick, danger = false, disabled = false, placement}: {label: string; icon: ReactNode; onClick: (button: HTMLButtonElement) => void; danger?: boolean; disabled?: boolean; /** Where the tooltip opens when above would cover what stands there. */ placement?: "right" | "bottom"}) {
    return <EventTooltip content={label} placement={placement} silent>{() => <button type="button" className={`ib-icon-btn${danger ? " event-pp-danger-icon" : ""}`} aria-label={label} disabled={disabled} onClick={event => onClick(event.currentTarget)}>{icon}</button>}</EventTooltip>;
}
