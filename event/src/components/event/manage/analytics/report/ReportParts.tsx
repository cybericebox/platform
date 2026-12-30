import type {ReactNode} from "react";

/** One block of the report: a heading that says the conclusion, a line that says what is shown. */
export function Card({title, sub, className = "", children}: {title: string; sub?: string; className?: string; children: ReactNode}) {
    return <section className={`event-report__card ${className}`.trim()} aria-label={title}>
        <h2>{title}</h2>
        {sub && <p className="event-report__sub">{sub}</p>}
        {children}
    </section>;
}

/** Horizontal bars: what, a track filled by its share, the value. */
export function Bars({rows}: {rows: {key: string; label: string; share: number; value: string}[]}) {
    return <ul className="event-report__bars">{rows.map(row => <li key={row.key}>
        <span>{row.label}</span>
        <span className="event-report__track" aria-hidden="true"><i style={{width: `${Math.min(100, row.share * 100)}%`}} /></span>
        <b>{row.value}</b>
    </li>)}</ul>;
}

export function Lines({title, rows}: {title?: string; rows: {key: string; label: ReactNode; note?: string; value: ReactNode}[]}) {
    return <>
        {title && <h3>{title}</h3>}
        <ul className="event-report__lines">{rows.map(row => <li key={row.key}><span>{row.label}{row.note && <small>{row.note}</small>}</span><span>{row.value}</span></li>)}</ul>
    </>;
}
