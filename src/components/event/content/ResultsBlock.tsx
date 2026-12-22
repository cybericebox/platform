"use client";

import {useQuery} from "@tanstack/react-query";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {EmptyState} from "@/components/ui/EmptyState";
import {getResultsBlockScreen} from "@/api/manageLive";
import {ManageApiError} from "@/api/manage";
import {LiveCanvas} from "@/components/event/live/LiveCanvas";
import {useLiveResults} from "@/components/event/live/useLiveResults";
import {liveResultsForScene, useLiveSceneState} from "@/components/event/live/LiveScreen";
import {liveSceneLayout} from "@/components/event/live/liveScenes";
import {livePhoneWidth} from "@/components/event/live/liveText";
import {useElementSize} from "@/components/event/live/LiveParts";
import {t} from "@/i18n/t";
import "./resultsBlock.css";

// A results block of a page: the screen the organizer chose, drawn to the
// width of the page and kept live. Who sees it is decided by the page; what
// it reads is decided by the screen's own blocks. The screen link is never
// part of what the page gets.
export function ResultsBlock({eventID, page, blockID, preview}: {eventID: string; page?: string; blockID: string; preview?: boolean}) {
    const ref = page ? {page, block: blockID} : undefined;
    const screen = useQuery({
        queryKey: ["event-results-block", eventID, page, blockID], queryFn: () => getResultsBlockScreen(eventID, ref!),
        enabled: !!ref && !preview, retry: false, refetchInterval: 60_000, refetchOnWindowFocus: false,
    });
    const refreshSeconds = screen.data?.Layout.refreshSeconds ?? 10;
    const {results} = useLiveResults(eventID, !!screen.data, {block: ref, refreshSeconds});
    const [boxRef, box] = useElementSize<HTMLDivElement>();
    const event = screen.data?.Event;
    const state = useLiveSceneState(event ?? placeholderEvent, results.data?.Freeze);
    if (preview || !ref) return <div className="ib-block-results"><EmptyState compact message={t("content.results.preview")} /></div>;
    if (screen.isError) {
        const closed = screen.error instanceof ManageApiError && [403, 404].includes(screen.error.status);
        return <div className="ib-block-results">{closed
            ? <EmptyState compact message={t("content.results.closed")} />
            : <EventLoadError compact message={t("content.results.loadFailed")} error={screen.error} onRetry={() => void screen.refetch()} />}</div>;
    }
    if (!screen.data || !event || !state) return <div className="ib-block-results ib-block-results--loading"><EventLoading event={event} compact label={t("live.loading")} /></div>;
    if (results.isError && !results.data) return <div className="ib-block-results"><EventLoadError compact message={t("content.results.loadFailed")} error={results.error} onRetry={() => void results.refetch()} /></div>;
    const layout = liveSceneLayout(screen.data.Layout, state);
    // A narrow page (a phone) stacks the blocks; a wide one keeps the screen's own shape.
    const stack = box.width > 0 && box.width <= livePhoneWidth;
    const ratio = `${layout.screen.width} / ${layout.screen.height}`;
    return <div className="ib-block-results" data-theme-screen={layout.theme}>
        <div ref={boxRef} className={`ib-block-results__screen${stack ? " is-stacked" : ""}`} style={stack ? undefined : {aspectRatio: ratio}}>
            <LiveCanvas layout={layout} event={event} stack={stack} stages={screen.data.Stages} results={liveResultsForScene(results.data, state)} />
        </div>
    </div>;
}

// Until the screen answers there is no event to read the scene from.
const placeholderEvent = {StartTime: new Date(0).toISOString(), FinishTime: null} as unknown as Parameters<typeof useLiveSceneState>[0];
