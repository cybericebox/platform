"use client";

import { useT } from "@/i18n/useT"
import {useMemo, useSyncExternalStore, type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {EmptyState} from "@/components/ui/EmptyState";
import {getResultsBlockScreen, getResultsPageScreen} from "@/api/manageLive";
import {ManageApiError} from "@/api/manage";
import {LiveCanvas} from "@/components/event/live/LiveCanvas";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {useLiveResults} from "@/components/event/live/useLiveResults";
import {liveResultsForScene, useLiveSceneState} from "@/components/event/live/LiveScreen";
import {liveSceneLayout} from "@/components/event/live/liveScenes";
import {livePhoneWidth} from "@/components/event/live/liveText";
import {useElementSize} from "@/components/event/live/LiveParts";
import {usePartNamesAtTheirTime} from "@/components/event/live/usePartNamesAtTheirTime";
import "./resultsBlock.css";

// The theme of the site, as on <html>: the built-in page follows it (a block keeps the theme of its screen).
function watchSiteTheme(changed: () => void) {
    const observer = new MutationObserver(changed);
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ["data-theme"]});
    return () => observer.disconnect();
}
const siteTheme = () => document.documentElement.dataset.theme === "dark" ? "dark" as const : "light" as const;

// A results block of a page: the screen the organizer chose, drawn to the
// width of the page and kept live. Who sees it is decided by the page; what
// it reads is decided by the screen's own blocks. The screen link is never
// part of what the page gets.
// `builtin` is the results page every event has: the same table without a page or a block.
export function ResultsBlock({eventID, page, blockID, preview, builtin}: {eventID: string; page?: string; blockID?: string; preview?: boolean; builtin?: boolean}) {
    const t = useT()
    const ref = page && blockID ? {page, block: blockID} : undefined;
    const readable = builtin || !!ref;
    const screen = useQuery({
        queryKey: ["event-results-block", eventID, page, blockID], queryFn: () => ref ? getResultsBlockScreen(eventID, ref) : getResultsPageScreen(eventID),
        enabled: readable && !preview, retry: false, refetchInterval: 60_000, refetchOnWindowFocus: false,
    });
    usePartNamesAtTheirTime({
        queryKey: ["event-results-block", eventID, page, blockID], screen: screen.data, readAt: screen.dataUpdatedAt,
        read: (at, signal) => ref ? getResultsBlockScreen(eventID, ref, at, signal) : getResultsPageScreen(eventID, at, signal),
        lostOn: error => error instanceof ManageApiError && [403, 404].includes(error.status),
        onLost: () => void screen.refetch(),
    });
    const refreshSeconds = screen.data?.Layout.refreshSeconds ?? 10;
    const {results} = useLiveResults(eventID, !!screen.data, {block: ref, reader: true, refreshSeconds});
    const [boxRef, box] = useElementSize<HTMLDivElement>();
    const theme = useSyncExternalStore(watchSiteTheme, siteTheme, () => "light" as const);
    // A participant finds their own team in the table.
    const ownTeamID = useParticipantContext()?.ownTeam?.ID ?? null;
    const reader = useMemo(() => ({ownTeamID}), [ownTeamID]);
    const event = screen.data?.Event;
    const state = useLiveSceneState(event ?? placeholderEvent, results.data?.Freeze);
    // The outer box is always there, so its width is measured from the first render: a narrow page (a phone) stacks the
    // blocks, a wide one keeps the screen's own shape.
    const stack = box.width > 0 && box.width <= livePhoneWidth;
    return <div className="ib-block-results" ref={boxRef}>{body()}</div>;

    function body(): ReactNode {
        if (preview || !readable) return <EmptyState picture="table" message={t("content.results.preview")} />;
        // Before the organizer opens the results the server answers 404 (403 when they are hidden from this reader): a calm line, not an error.
        const closedFor = (error: unknown) => error instanceof ManageApiError && [403, 404].includes(error.status);
        if (screen.isError) {
            const closed = closedFor(screen.error);
            return closed
                ? <EmptyState picture="table" message={t("content.results.closed")} />
                : <EventLoadError compact message={t("content.results.loadFailed")} error={screen.error} onRetry={() => void screen.refetch()} />;
        }
        if (!screen.data || !event || !state) return <div className="ib-block-results--loading"><EventLoading event={event} compact label={t("live.loading")} /></div>;
        if (results.isError && !results.data && closedFor(results.error)) return <EmptyState picture="table" message={t("content.results.closed")} />;
        if (results.isError && !results.data) return <EventLoadError compact message={t("content.results.loadFailed")} error={results.error} onRetry={() => void results.refetch()} />;
        const scene = liveSceneLayout(screen.data.Layout, state);
        const layout = builtin ? {...scene, theme} : scene;
        return <div className={`ib-block-results__screen${stack ? " is-stacked" : ""}${builtin ? " is-builtin" : ""}`} data-theme-screen={layout.theme} style={stack ? undefined : {aspectRatio: `${layout.screen.width} / ${layout.screen.height}`}}>
            <LiveCanvas layout={layout} event={event} stack={stack} reader={reader} stages={screen.data.Stages} results={liveResultsForScene(results.data, state)} />
        </div>;
    }
}

// Until the screen answers there is no event to read the scene from.
const placeholderEvent = {StartTime: new Date(0).toISOString(), FinishTime: null} as unknown as Parameters<typeof useLiveSceneState>[0];
