"use client";

import { useT } from "@/i18n/useT"
import type {ReactNode} from "react";
import {CircleHelp} from "lucide-react";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {SortHeader} from "../../TableFilters";
import type {TableSort} from "../../tableFilterModel";
import "../analytics.css";
import "./tasks.css";

// A block of “Task” / “Progress”: the heading with its hint (?) and actions,
// then the content (a chart or a table) that keeps its own constant size.
export function SectionBlock({title, subtitle, hint, actions, children}: {
    title: string; subtitle?: string; hint: string; actions?: ReactNode; children: ReactNode;
}) {
    return <section className="event-analytics__block" aria-label={title}>
        <div className="event-analytics__block-head">
            <div className="event-analytics-tasks__title">
                <h2>{title}</h2>
                <HelpButton label={title} hint={hint} />
                {subtitle && <p>{subtitle}</p>}
            </div>
            {actions && <div className="event-analytics-tasks__actions">{actions}</div>}
        </div>
        {children}
    </section>;
}

// The (?) that explains a heading or a column.
export function HelpButton({label, hint, size = 14}: {label: string; hint: string; size?: number}) {
    const t = useT()
    return <EventTooltip help content={hint}>{id => <button className="event-brand-help" type="button" aria-label={t("manage.fields.aboutField", {title: label})} aria-describedby={id}><CircleHelp size={size} /></button>}</EventTooltip>;
}

// A sortable column heading with its (?).
export function HelpHead({column, label, hint, numeric = false, sort, onSort}: {column: string; label: string; hint: string; numeric?: boolean; sort: TableSort; onSort: (sort: TableSort) => void}) {
    return <SortHeader columnKey={column} label={label} numeric={numeric} sort={sort} onSort={onSort}><HelpButton label={label} hint={hint} size={12} /></SortHeader>;
}
