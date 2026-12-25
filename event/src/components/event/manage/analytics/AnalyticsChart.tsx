"use client";

import {useEffect, useMemo, useRef, useState} from "react";
import ReactECharts from "echarts-for-react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {EmptyState} from "@/components/ui/EmptyState";
import {useChartTokens} from "@/components/event/charts/chartTokens";
import type {ChartState} from "./analyticsModel";
import {compactChartOption} from "./chartLayout";
import type {EmptyKind} from "@/components/state-pictures/StatePicture";
import "./analytics.css";

// The chart block every analytics section uses. It has a constant height, and
// its loading, error and empty states are centred inside that same block, so
// nothing jumps between them. `option` is an ECharts option (see
// activityChart.ts for the shared style).
export function AnalyticsChart({event, state, option, height = 340, emptyPicture = "line", ariaLabel, loadingLabel, errorMessage, emptyMessage, onRetry, error}: {
    event: PublicEventInfo;
    state: ChartState;
    option?: object;
    height?: number;
    /** The empty picture: the shape the chart would have had. */
    emptyPicture?: EmptyKind;
    ariaLabel: string;
    loadingLabel: string;
    errorMessage: string;
    emptyMessage: string;
    onRetry?: () => void;
    error?: unknown;
}) {
    const box = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    useEffect(() => {
        const node = box.current;
        if (!node || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    const fitted = useMemo(() => option && compactChartOption(option as Record<string, unknown>, width), [option, width]);
    const resolved = useChartTokens(fitted);
    return <div ref={box} className="event-analytics-chart" style={{height, "--event-block-state-h": `${height}px`} as React.CSSProperties} role="img" aria-label={ariaLabel} aria-busy={state === "loading"}>
        {state === "loading" && <EventLoading event={event} label={loadingLabel} />}
        {state === "error" && <EventLoadError message={errorMessage} onRetry={onRetry} error={error} />}
        {state === "empty" && <EmptyState message={emptyMessage} picture={emptyPicture} />}
        {state === "ready" && option && <ReactECharts style={{height: "100%", width: "100%"}} option={resolved ?? {}} notMerge />}
    </div>;
}
