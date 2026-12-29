"use client";

import type {ReactNode} from "react";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import "./analytics.css";

// The frame of every analytics section: its actions (live status, filter, export) in the page line, then the content. The name of the section stands in the menu and the tabs, so the page repeats none; a screen reader still gets it.
// `table`: the section is one table that takes the page.
export function AnalyticsPage({title, actions, filter, className = "", table = false, children}: {
    title: string;
    actions?: ReactNode;
    // A row of its own under the line, for a page that has not moved its filter into the line.
    filter?: ReactNode;
    className?: string;
    table?: boolean;
    children: ReactNode;
}) {
    return <div className={`event-manage-settings event-page-wide event-analytics${table ? " event-analytics--table event-table-bleed ib-index" : ""}${className ? ` ${className}` : ""}`}>
        <PageName>{title}</PageName>
        {actions && <PageAction>{actions}</PageAction>}
        {filter && <div className="event-analytics__filter">{filter}</div>}
        {children}
    </div>;
}

// Two views of one section: one at a time takes the page.
export function AnalyticsViews<T extends string>({label, value, onChange, options}: {label: string; value: T; onChange: (value: T) => void; options: {value: T; label: string}[]}) {
    return <div className="ib-seg event-analytics__views" role="group" aria-label={label}>
        {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.label}</button>)}
    </div>;
}
