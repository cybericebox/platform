"use client";

import { useT } from "@/i18n/useT"
import type {ReactNode} from "react";
import {CircleHelp} from "lucide-react";
import {analyticsTableExportPath, type CommunicationsTable, type ParticipantsTable} from "@/api/manageAnalyticsPeople";
import type {AnalyticsPeriod} from "@/api/manageAnalytics";
import {CsvButton} from "./progress/CsvButton";
import {EventTooltip} from "@/components/ui/EventTooltip";
import "./analytics.css";
import "./people.css";

// One block of a section page: the heading with its hint (?) and actions, then
// the content (a chart, a table or a list) that keeps its own constant size.
export function AnalyticsBlock({title, subtitle, hint, actions, className = "", children}: {
    title: string;
    subtitle?: string;
    hint: string;
    actions?: ReactNode;
    className?: string;
    children: ReactNode;
}) {
    const t = useT()
    return <section className={`event-analytics__block${className ? ` ${className}` : ""}`} aria-label={title}>
        <div className="event-analytics__block-head">
            <div className="event-analytics-people__title">
                <h2>{title}</h2>
                <EventTooltip help content={hint}>{id => <button className="event-brand-help" type="button" aria-label={t("manage.fields.aboutField", {title})} aria-describedby={id}><CircleHelp size={14} /></button>}</EventTooltip>
                {subtitle && <p>{subtitle}</p>}
            </div>
            {actions && <div className="event-analytics-people__actions">{actions}</div>}
        </div>
        {children}
    </section>;
}

// The CSV of one table of a section (`export.csv?table=`), in a block heading.
export function AnalyticsTableExport({eventID, section, table, period, disabled = false}: {
    eventID: string;
    section: "participants" | "communications";
    table: ParticipantsTable | CommunicationsTable;
    period: AnalyticsPeriod;
    disabled?: boolean;
}) {
    return <CsvButton eventID={eventID} path={analyticsTableExportPath(section, table, period)} name={`analytics-${section}-${table}`} disabled={disabled} />;
}
