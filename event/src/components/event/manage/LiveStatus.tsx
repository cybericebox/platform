"use client";

import {useT} from "@/i18n/useT"
import {useEffect, useState} from "react";
import {RefreshCw} from "lucide-react";
import {LiveSign} from "@ui/live/LiveSign";
import {EventTooltip} from "@/components/ui/EventTooltip";
import type {StreamMode} from "@/utils/eventStream";
import {staleStreamMs} from "@/utils/streamTiming";

// How a page keeps its data fresh. A page that updates itself (a stream or polling) shows the shared live sign before
// «⋯»: green with the time of the last update, grey when the connection is lost. A list that does not has only its
// refresh button.
export type DataFreshness =
    | {kind: "stream"; mode: StreamMode; pollSeconds: number; failing?: boolean}
    | {kind: "polling"; seconds: number; failing?: boolean}
    | {kind: "manual"; onRefresh: () => void; refreshing: boolean};

type Shown = "live" | "reconnecting" | "polling" | "offline" | "manual";

// What the data does now. A stream whose last confirmation (updatedAt) is older
// than staleStreamMs is never taken as live.
export function shownFreshness(freshness: DataFreshness, updatedAt: number, now: number): Shown {
    if (freshness.kind === "manual") return "manual";
    if (freshness.kind === "polling") return freshness.failing ? "offline" : "polling";
    if (freshness.mode === "fallback") return freshness.failing ? "offline" : "polling";
    if (freshness.mode === "live" && updatedAt > 0 && now - updatedAt <= staleStreamMs) return "live";
    return "reconnecting";
}

// updatedAt is the last time the data was confirmed fresh: a reload, a live
// event or a stream heartbeat, whichever came last. `hint` adds a sentence of the page to the tooltip.
export function LiveStatus({freshness, updatedAt, hint}: {freshness: DataFreshness; updatedAt: number; hint?: string}) {
    const t = useT()
    const [now, setNow] = useState(() => Date.now());
    // Re-check staleness while nothing else re-renders the header.
    useEffect(() => {
        if (freshness.kind !== "stream") return;
        const id = setInterval(() => setNow(Date.now()), 5000);
        return () => clearInterval(id);
    }, [freshness.kind]);
    const shown = shownFreshness(freshness, updatedAt, now);
    if (freshness.kind === "manual") return <EventTooltip content={t("manage.live.hint.manual")} silent>{() => <button className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.live.refresh")} disabled={freshness.refreshing} onClick={freshness.onRefresh}>
        <RefreshCw size={16} aria-hidden="true" />
    </button>}</EventTooltip>;
    // Before the first answer a connecting stream has nothing to say.
    if (shown === "reconnecting" && updatedAt <= 0) return null;
    return <LiveSign updatedAt={updatedAt} offline={shown === "offline" || shown === "reconnecting"} note={hint} />;
}
