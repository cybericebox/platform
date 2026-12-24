"use client";

import { useT } from "@/i18n/useT"
import {type CSSProperties} from "react";
import {CircleHelp} from "lucide-react";
import Link from "next/link";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {statRowSizes} from "./statRows";
import "./analytics.css";

// One number of a counter grid: label, value, an optional note under it, and
// the hint (?) that explains what is counted. With `href` the whole tile links
// to the section that has the detail. `icon` (decorative) goes before the label.
export function AnalyticsStat({label, value, note, hint, href, icon}: {label: string; value: string; note?: string; hint: string; href?: string; icon?: React.ReactNode}) {
    const t = useT()
    return <div className={`event-analytics-stat${href ? " event-analytics-stat--link" : ""}`}>
        <div className="event-analytics-stat__label">
            {icon}
            <span>{label}</span>
            <EventTooltip help content={hint}>{id => <button className="event-brand-help" type="button" aria-label={t("manage.fields.aboutField", {title: label})} aria-describedby={id}><CircleHelp size={14} /></button>}</EventTooltip>
        </div>
        <strong className="event-analytics-stat__value">{href ? <Link href={href}>{value}</Link> : value}</strong>
        {note && <small className="event-analytics-stat__note">{note}</small>}
    </div>;
}

// The rows fill evenly whatever the number of tiles: each tile learns, for every number of columns that may fit, how
// many share its row; the styles pick the one for the width of the block.
export function AnalyticsStatGrid({label, children}: {label: string; children: React.ReactNode}) {
    // Not Children.toArray: conditions leave `false` behind, which is no tile.
    const tiles = [children].flat().filter(Boolean);
    const sizes = [2, 3, 4, 5, 6].map(max => [max, statRowSizes(tiles.length, max)] as const);
    return <section className="event-analytics-stats" aria-label={label}><div className="event-analytics-stats__rows">
        {tiles.map((tile, index) => <div className="event-analytics-stats__cell" key={index} style={Object.fromEntries(sizes.map(([max, row]) => [`--row-${max}`, row[index]])) as CSSProperties}>{tile}</div>)}
    </div></section>;
}
