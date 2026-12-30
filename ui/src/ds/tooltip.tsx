"use client";

import {useId, type ReactElement, type ReactNode} from "react";
import {HoverTooltip} from "@ui/controls/hover-tooltip";

// The shared tooltip as the event pages call it: the trigger is built with the id of the bubble.
// truncated shows the hint only while the trigger's text is actually cut off by an ellipsis;
// silent keeps a purely visual bubble out of the accessibility tree (its text is read elsewhere);
// help marks a «?» button whose only job is the bubble: a click, tap, Enter or Space toggles it.
type EventTooltipProps = {content: ReactNode; children: (id: string) => ReactNode; placement?: "top" | "bottom" | "right"; className?: string; truncated?: boolean; silent?: boolean; help?: boolean; off?: boolean};

export function EventTooltip({content, children, placement = "top", className, truncated = false, silent = truncated, help = false, off = false}: EventTooltipProps) {
    const id = useId();
    const text = typeof content === "string" ? content.replaceAll("\\n", "\n") : "";
    // HoverTooltip lays the lines out (tipCopy).
    const copy = text || content;
    return <HoverTooltip id={id} text={text} content={copy} wrap={typeof content !== "string"} side={placement} truncated={truncated} help={help} off={off}
        describe={silent ? false : "always"} className={`ib-tip${help ? " ib-tip--help" : ""}${className ? ` ${className}` : ""}`}>
        {children(id) as ReactElement}
    </HoverTooltip>;
}
