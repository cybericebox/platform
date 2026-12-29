"use client";

import {CircleHelp} from "lucide-react";
import {HoverTooltip} from "@ui/controls/hover-tooltip";

// A (?) help button: its lines are the shared tooltip, shown on hover and focus and pinned by a tap or click.
export function HelpTooltip({label, text}: {label: string; text: string}) {
    const lines = text.split("\n").filter(Boolean);
    return <HoverTooltip text={text} help focusHelp wrap content={<span className="event-help-tip__copy">{lines.map((line, index) => line.startsWith("• ")
        ? <span className="event-help-tip__point" key={index}>{line.slice(2)}</span>
        : <span key={index}>{line}</span>)}</span>}>
        <button className="event-brand-help" type="button" aria-label={label}>
            <CircleHelp size={15} />
        </button>
    </HoverTooltip>;
}
