import type {ReactNode} from "react";

// A group of the screen editor under its name, always open: a page has no folds.
export function Group({title, className = "", children}: {title: string; className?: string; children: ReactNode}) {
    return <section className={`event-live-group${className ? ` ${className}` : ""}`} aria-label={title}>
        <h3>{title}</h3>
        <div className="event-live-group__body">{children}</div>
    </section>;
}
