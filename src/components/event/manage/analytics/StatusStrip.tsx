"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useState} from "react";
import type {AnalyticsOverview as Overview} from "@/api/manageAnalytics";
import {t} from "@/i18n/t";
import {formatCount, formatDuration} from "./analyticsFormat";
import {eventPhase, eventProgress} from "./analyticsModel";
import "./analytics.css";

function useNow(active: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [active]);
    return now;
}

// 200000 s → “2 d 7 h”, shorter spans use the usual duration.
function span(seconds: number): string {
    const days = Math.floor(seconds / 86400);
    if (days > 0) return t("manage.analytics.status.daysHours", {d: days, h: Math.floor((seconds % 86400) / 3600)});
    return formatDuration(seconds);
}

const secondsBetween = (from: number, to: number) => Math.max(0, Math.floor((to - from) / 1000));

function Progress({value, label}: {value: number; label: string}) {
    const share = Math.round(value * 100);
    return <div className="event-analytics-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
        <span style={{width: `${share}%`}} />
    </div>;
}

// The strip on top: where the event is on the clock. Before the start it counts
// down and shows the registration; while running it shows elapsed / remaining
// with a progress bar; after the finish it shows the duration.
export function StatusStrip({overview}: {overview: Overview}) {
    const t = useT()
    const {Markers: markers, Participants: people} = overview;
    // A final report does not move; any other event ticks (the phase follows the clock).
    const now = useNow(!overview.Final);
    const phase = eventPhase(markers, overview.Final, now);
    const start = Date.parse(markers.StartAt);
    const finish = markers.FinishAt ? Date.parse(markers.FinishAt) : null;

    let title: string;
    let facts: {label: string; value: string}[];
    let progress: {value: number; label: string} | null = null;
    if (phase === "before") {
        title = t("manage.analytics.status.before");
        facts = [
            {label: t("manage.analytics.status.untilStart"), value: span(secondsBetween(now, start))},
            {label: t("manage.analytics.status.registered"), value: t("manage.analytics.status.registeredValue", {registered: formatCount(people.Registered), approved: formatCount(people.Approved)})},
        ];
        if (people.Registered > 0) progress = {value: people.Approved / people.Registered, label: t("manage.analytics.status.registrationProgress")};
    } else if (phase === "running") {
        title = t("manage.analytics.status.running");
        facts = [{label: t("manage.analytics.status.elapsed"), value: span(secondsBetween(start, now))}];
        if (finish !== null) facts.push({label: t("manage.analytics.status.remaining"), value: span(secondsBetween(now, finish))});
        const share = eventProgress(markers, now);
        if (share !== null) progress = {value: share, label: t("manage.analytics.status.timeProgress")};
    } else {
        title = t("manage.analytics.status.finished");
        facts = finish === null ? [] : [{label: t("manage.analytics.status.duration"), value: span(secondsBetween(start, finish))}];
    }
    return <section className={`event-analytics__block event-analytics-status event-analytics-status--${phase}`} aria-label={t("manage.analytics.status.label")}>
        <strong className="event-analytics-status__title">{title}</strong>
        <dl className="event-analytics-status__facts">{facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>
        {progress && <Progress {...progress} />}
    </section>;
}
