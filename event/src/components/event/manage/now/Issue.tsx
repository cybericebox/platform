"use client";

import Link from "next/link";
import type {ReactNode} from "react";
import {ChevronRight, Clock, TriangleAlert, type LucideIcon} from "lucide-react";

// One thing that needs a look: the whole row leads to where it is dealt with. `control` is a button that deals with it
// right here (the row is then no link); `quiet` is a thing to do rather than a trouble.
export function Issue({href, title, detail, action, control, quiet = false, icon}: {href?: string; title: string; detail?: string; /** Drawn as a button in the row, when what to do there needs saying. */ action?: string; control?: ReactNode; quiet?: boolean; icon?: LucideIcon}) {
    const Icon = icon ?? (quiet ? Clock : TriangleAlert);
    const body = <>
        <span className={`event-now__sign${quiet ? " is-quiet" : ""}`} aria-hidden="true"><Icon className="ib-icon" /></span>
        <span className="event-now__what"><b>{title}</b>{detail && <small>{detail}</small>}</span>
        {control ?? (action ? <span className="ib-btn ib-btn--sm event-now__action">{action}</span> : <ChevronRight className="event-now__go" size={16} aria-hidden="true" />)}
    </>;
    return href && !control ? <Link className="event-now__issue" href={href}>{body}</Link> : <div className="event-now__issue">{body}</div>;
}
