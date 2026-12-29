import type {ReactNode} from "react";
import "./panel.css";

/** One titled part of the block beside the table; with nothing in it, one line that says so. */
export function Part({title, empty, children}: {title: string; empty?: string; children?: ReactNode}) {
    return <section className="event-analytics-part" aria-label={title}>
        <h3>{title}</h3>
        {empty ? <p>{empty}</p> : children}
    </section>;
}
