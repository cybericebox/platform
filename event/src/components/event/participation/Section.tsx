import type {ReactNode} from "react";

// A block of a participant page under its own name, open: a page has no folds.
export function Section({title, children}: {title: string; children: ReactNode}) {
    return <section className="event-pp-section" aria-label={title}>
        <h2>{title}</h2>
        {children}
    </section>;
}
