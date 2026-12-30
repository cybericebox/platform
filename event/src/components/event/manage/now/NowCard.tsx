"use client";

import type {ReactNode} from "react";

export type Point = {key: string; at: number; label: string; /** Kept when labels would touch: the ends and «now». */ main?: boolean; reached: boolean};

// Labels nearer than this share of the line would run into each other.
const APART = 14;

// What is named under the line: the main points first, then the others where there is room.
function labelled(points: Point[]): Set<string> {
    const taken: number[] = [];
    const kept = new Set<string>();
    // The ends first, then «now», then the parts: whatever has no room stays a dot with its name in the tooltip.
    const rank = (item: Point) => item.main ? item.key === "now" ? 1 : 0 : 2;
    for (const point of [...points].sort((a, b) => rank(a) - rank(b))) {
        if (taken.some(at => Math.abs(at - point.at) < APART)) continue;
        taken.push(point.at);
        kept.add(point.key);
    }
    return kept;
}

// The line of the event: its moments as dots, filled up to `fill` percent.
export function Timeline({points, fill}: {points: Point[]; fill: number}) {
    const named = labelled(points);
    return <div className="event-now__line">
        <i aria-hidden="true" /><i className="is-filled" style={{width: `${fill}%`}} aria-hidden="true" />
        <ol>{points.map(point => <li key={point.key} style={{"--at": point.at / 100} as React.CSSProperties}
            className={[point.reached && "is-reached", point.main && "is-main", point.at <= 8 && "is-start", point.at >= 92 && "is-end"].filter(Boolean).join(" ")} title={point.label}>
            <b aria-hidden="true" />{named.has(point.key) && <span>{point.label}</span>}
        </li>)}</ol>
    </div>;
}

/** «What now»: the state of the event, one large line, and the line of its time. */
export function NowCard({name, chip, tone = "", label, big, timer, points, fill, children}: {
    name: string; chip: string; tone?: "" | "ok"; label: ReactNode; big: ReactNode; /** The big line is a running clock. */ timer?: boolean; points: Point[]; fill: number; children?: ReactNode;
}) {
    return <section className="event-now__card event-now__status" aria-label={name}>
        <p className="event-now__state"><span className={`ib-tag${tone ? ` ib-tag--${tone}` : ""}`}>{chip}</span>{label && <span>{label}</span>}</p>
        <b className="event-now__big ib-num" {...(timer ? {role: "timer", "aria-live": "off" as const} : {})}>{big}</b>
        <Timeline points={points} fill={fill} />
        {children}
    </section>;
}
